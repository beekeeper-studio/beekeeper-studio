import { EventEmitter } from "./EventEmitter";
import fs from "fs";
import net from "net";
import { isWindowsPipePath } from "./socketPath";
import {
  JSONRPC,
  JSONRPCErrorCode,
  createJSONRPCErrorResponse,
  createJSONRPCNotification,
  isJSONRPCID,
  type JSONRPCID,
  type JSONRPCRequest,
  type JSONRPCResponse,
} from "json-rpc-2.0";
import {
  isErrorResponse,
  isMessage,
  isRequest,
  isResponse,
  type Disposable,
} from "./protocol";

const DEFAULT_MAX_REQUEST_BYTES = 16 * 1024 * 1024;

/** What the port reports after answering one request. */
export interface RequestHandledEvent {
  /** Null when the message was not a valid request. */
  request: JSONRPCRequest | null;
  response: JSONRPCResponse;
  durationMs: number;
  /** The size of this response, without the brackets and commas of a batch. */
  responseBytes: number;
}

export interface Logger {
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
}

/** JSON has no bigint; keep it a number when that loses nothing. */
function serializeBigInt(_key: string, value: unknown): unknown {
  if (typeof value === "bigint") {
    const num = Number(value);
    return Number.isSafeInteger(num) ? num : value.toString();
  }
  return value;
}

/**
 * Takes over a connection whose first message a StreamMatcher picked, such as
 * an MCP client piped through `bks mcp`. `received` is everything read so
 * far, first line included, as utf8 text. The socket is paused: pipe() or
 * resume() it to read the rest.
 */
export type StreamHandler = (socket: net.Socket, received: string) => void;

/** Picks the connections a StreamHandler takes over, by their first message. */
export type StreamMatcher = (message: JSONRPCRequest) => boolean;

/** Why `message` is not a valid JSON-RPC 2.0 request or notification, or null when it is. */
function invalidReason(message: unknown): string | null {
  if (!message || typeof message !== "object" || Array.isArray(message)) {
    return "Invalid request: expected a request object.";
  }
  const object = message as Record<string, unknown>;
  if (object.jsonrpc !== JSONRPC) {
    return 'Invalid request: "jsonrpc" must be "2.0".';
  }
  if (typeof object.method !== "string") {
    return 'Invalid request: "method" must be a string.';
  }
  if ("id" in object && !isJSONRPCID(object.id)) {
    return 'Invalid request: "id" must be a string, a number or null.';
  }
  if (
    "params" in object &&
    (object.params === null || typeof object.params !== "object")
  ) {
    return 'Invalid request: "params" must be an object or an array.';
  }
  return null;
}

/** The id to answer an invalid message with: its own when it can be read, null otherwise. */
function idOf(message: unknown): JSONRPCID {
  const id = (message as { id?: unknown } | null)?.id;
  return isJSONRPCID(id) ? id : null;
}

type Parsed = { ok: true; value: unknown } | { ok: false };

function parseLine(line: string): Parsed {
  try {
    return { ok: true, value: JSON.parse(line) };
  } catch {
    return { ok: false };
  }
}

export interface SocketServerPortOptions {
  socketPath: string;
  /** A request line longer than this is rejected. SQL text is the only sizeable input. */
  maxRequestBytes?: number;
  /** Defaults to the console. */
  logger?: Logger;
}

export class SocketServerPortError extends Error {
  static readonly SocketPathNotProvided = "SOCKET_PATH_NOT_PROVIDED";

  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "SocketServerPortError";
  }
}

/**
 * What one request line asked: a single message, or a batch. It is answered
 * once, when every request in it has its response.
 */
interface Exchange {
  socket: net.Socket;
  batch: boolean;
  /** Serialized responses, in the order they were ready. */
  responses: string[];
  /** Requests still running. */
  waiting: Set<PendingRequest>;
  finished: boolean;
  hangUp: () => void;
}

interface PendingRequest {
  exchange: Exchange;
  request: JSONRPCRequest;
  started: number;
}

/** Resolves true when something is listening at the path, false when nothing answers. */
export function probeSocket(
  socketPath: string,
  timeoutMs = 1000,
): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.createConnection(socketPath);
    const done = (alive: boolean) => {
      clearTimeout(timer);
      socket.removeAllListeners();
      socket.destroy();
      resolve(alive);
    };
    const timer = setTimeout(() => done(false), timeoutMs);
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
  });
}

/** A port adapter that lets RpcServer serve requests over a local socket. */
export class SocketServerPort extends EventEmitter<{
  message: (event: { data: JSONRPCRequest; connectionId?: string }) => void;
  requestHandled: (event: RequestHandledEvent) => void;
  connectionClosed: (event: { connectionId: string }) => void;
}> {
  private server: net.Server | null = null;
  private started = false;
  private readonly sockets = new Set<net.Socket>();
  private readonly pending = new Map<JSONRPCID, PendingRequest>();
  private stream: { match: StreamMatcher; handler: StreamHandler } | null =
    null;
  /** Picks connections the port keeps open and answers message by message (MCP over `bks mcp`). */
  private persistentMatch: StreamMatcher | null = null;
  private nextConnectionId = 0;
  /** Requests running on a persistent connection, by a connection-scoped id. */
  private readonly persistentPending = new Map<
    JSONRPCID,
    { socket: net.Socket; connectionId: string; originalId: JSONRPCID; started: number }
  >();
  private readonly maxRequestBytes: number;
  private readonly log: Logger;

  constructor(private readonly options: SocketServerPortOptions) {
    super();
    this.maxRequestBytes = options.maxRequestBytes ?? DEFAULT_MAX_REQUEST_BYTES;
    this.log = options.logger ?? console;
    this.handleConnection = this.handleConnection.bind(this);
    this.handleError = this.handleError.bind(this);
  }

  get socketPath(): string {
    return this.options.socketPath;
  }

  get listening(): boolean {
    return !!this.server?.listening;
  }

  /**
   * @throws {SocketServerPortError} without a socket path
   * @throws {Error} with code EADDRINUSE when another instance serves the socket
   */
  async start(): Promise<void> {
    if (this.started) {
      this.log.warn("Calling start when already started");
      return;
    }
    const socketPath = this.options.socketPath;
    if (!socketPath) {
      throw new SocketServerPortError(
        SocketServerPortError.SocketPathNotProvided,
        "No CLI socket path was provided.",
      );
    }

    if (!isWindowsPipePath(socketPath)) {
      await this.removeStaleSocketFile();
    }

    // allowHalfOpen: a client may send its request and close its writing side
    // before the reply is ready; the reply still has to go out.
    const server = net.createServer(
      { allowHalfOpen: true },
      this.handleConnection,
    );
    server.on("error", this.handleError);

    await this.listen(server);

    if (!isWindowsPipePath(socketPath)) {
      // Only the user who runs the app gets to talk to its database connections.
      try {
        fs.chmodSync(socketPath, 0o600);
      } catch (error) {
        this.log.warn(`Could not restrict permissions on ${socketPath}`, error);
      }
    }

    this.server = server;
    this.started = true;
    this.log.info(`CLI listening at ${socketPath}`);
  }

  async stop(): Promise<void> {
    const server = this.server;
    this.server = null;
    this.started = false;
    for (const socket of this.sockets) {
      socket.destroy();
    }
    this.sockets.clear();
    if (!server) {
      return;
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
    this.removeSocketFile();
  }

  /** For process 'exit' handlers, where nothing asynchronous runs anymore. */
  stopSync(): void {
    const server = this.server;
    this.server = null;
    this.started = false;
    for (const socket of this.sockets) {
      socket.destroy();
    }
    this.sockets.clear();
    // An instance that never listened must not delete the socket another instance is serving.
    if (!server) {
      return;
    }
    try {
      server.close();
    } catch {
      // nothing to do, the process is going away
    }
    this.removeSocketFile();
  }

  /**
   * Hands connections whose first message `match` picks to `handler`, instead
   * of answering them here. The handler owns the socket from then on, and
   * stop() still closes it. A batch is never handed over.
   */
  onStream(match: StreamMatcher, handler: StreamHandler): Disposable {
    const stream = { match, handler };
    this.stream = stream;
    return {
      dispose: () => {
        if (this.stream === stream) {
          this.stream = null;
        }
      },
    };
  }

  /**
   * Keeps open a connection whose first message `match` picks, answering each
   * newline-delimited message instead of closing after one. Every request is
   * tagged with a connection id, so the server can tell the connections apart,
   * and `connectionClosed` fires when the socket closes. For MCP over `bks mcp`:
   * an agent keeps one connection and sends many messages on it. `bks` commands,
   * which send one message and half-close, are untouched.
   */
  onPersistent(match: StreamMatcher): Disposable {
    this.persistentMatch = match;
    return {
      dispose: () => {
        if (this.persistentMatch === match) {
          this.persistentMatch = null;
        }
      },
    };
  }

  /** Called by RpcServer with each response. */
  postMessage(message: unknown): void {
    if (!isResponse(message)) {
      return;
    }
    const persistent = this.persistentPending.get(message.id);
    if (persistent) {
      this.persistentPending.delete(message.id);
      this.writeLine(
        persistent.socket,
        { ...message, id: persistent.originalId },
        persistent.started,
      );
      return;
    }
    const pending = this.pending.get(message.id);
    if (!pending) {
      return;
    }
    this.pending.delete(message.id);
    pending.exchange.waiting.delete(pending);

    if (
      isErrorResponse(message) &&
      message.error.code === JSONRPCErrorCode.InternalError
    ) {
      this.log.error("CLI request failed", message.error.message);
    }
    this.addResponse(pending.exchange, pending.request, message, pending.started);
    this.finishIfDone(pending.exchange);
  }

  private async listen(server: net.Server): Promise<void> {
    const socketPath = this.options.socketPath;
    try {
      await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(socketPath, () => {
          server.off("error", reject);
          resolve();
        });
      });
    } catch (error) {
      if (error?.code === "EADDRINUSE") {
        this.log.warn(
          `Another Beekeeper Studio instance is serving the CLI at ${socketPath}`,
        );
      }
      throw error;
    }
  }

  private handleError(error: Error): void {
    this.log.error("CLI socket server error", error);
  }

  private async removeStaleSocketFile(): Promise<void> {
    const socketPath = this.options.socketPath;
    if (!fs.existsSync(socketPath)) {
      return;
    }
    // A file left behind by a crashed instance blocks listen() with EADDRINUSE,
    // but so does a live instance. Only remove it when nothing answers.
    if (await probeSocket(socketPath)) {
      return;
    }
    try {
      fs.unlinkSync(socketPath);
      this.log.info(`Removed stale CLI socket ${socketPath}`);
    } catch (error) {
      this.log.warn(`Could not remove stale CLI socket ${socketPath}`, error);
    }
  }

  private removeSocketFile(): void {
    const socketPath = this.options.socketPath;
    if (isWindowsPipePath(socketPath)) {
      return;
    }
    try {
      if (fs.existsSync(socketPath)) {
        fs.unlinkSync(socketPath);
      }
    } catch (error) {
      this.log.warn(`Could not remove CLI socket ${socketPath}`, error);
    }
  }

  private handleConnection(socket: net.Socket): void {
    this.sockets.add(socket);
    socket.on("close", () => this.sockets.delete(socket));
    socket.on("error", (error) =>
      this.log.warn("CLI client socket error", error?.message ?? error),
    );
    socket.setEncoding("utf8");

    let buffer = "";
    let handled = false;

    const onData = (chunk: string) => {
      if (handled) {
        return;
      }
      buffer += chunk;
      if (buffer.length > this.maxRequestBytes) {
        handled = true;
        this.respondError(
          socket,
          JSONRPCErrorCode.InvalidRequest,
          `Request is larger than ${this.maxRequestBytes} bytes.`,
        );
        return;
      }
      const newline = buffer.indexOf("\n");
      if (newline === -1) {
        return;
      }
      handled = true;
      const parsed = parseLine(buffer.slice(0, newline));
      const stream = this.stream;
      if (
        stream &&
        parsed.ok &&
        isMessage(parsed.value) &&
        stream.match(parsed.value)
      ) {
        socket.off("data", onData);
        socket.off("end", onEnd);
        // Paused until the handler reads: pipe() resumes it.
        socket.pause();
        stream.handler(socket, buffer);
        return;
      }
      if (
        this.persistentMatch &&
        parsed.ok &&
        isMessage(parsed.value) &&
        this.persistentMatch(parsed.value)
      ) {
        socket.off("data", onData);
        socket.off("end", onEnd);
        this.startPersistent(socket, buffer);
        return;
      }
      this.handleParsed(socket, parsed);
    };

    // A client that half-closes without a trailing newline still gets an answer.
    const onEnd = () => {
      if (handled) {
        return;
      }
      handled = true;
      if (buffer.trim()) {
        this.handleParsed(socket, parseLine(buffer));
      } else {
        socket.end();
      }
    };

    socket.on("data", onData);
    socket.on("end", onEnd);
  }

  /** Takes over a connection that `onPersistent` matched, answering each line until it closes. */
  private startPersistent(socket: net.Socket, initial: string): void {
    const connectionId = String(++this.nextConnectionId);
    let buffer = this.drainPersistent(socket, connectionId, initial);

    socket.on("data", (chunk: string) => {
      buffer = this.drainPersistent(socket, connectionId, buffer + chunk);
    });
    // The client closed its writing side (e.g. `bks mcp` ended): close ours too.
    socket.once("end", () => socket.end());
    socket.once("close", () => this.closePersistent(connectionId));
  }

  /** Answers every complete line in `buffer`, and returns what is left after the last newline. */
  private drainPersistent(
    socket: net.Socket,
    connectionId: string,
    buffer: string,
  ): string {
    let newline = buffer.indexOf("\n");
    while (newline !== -1) {
      const line = buffer.slice(0, newline);
      buffer = buffer.slice(newline + 1);
      if (line.length > this.maxRequestBytes) {
        this.writeLine(
          socket,
          createJSONRPCErrorResponse(
            null,
            JSONRPCErrorCode.InvalidRequest,
            `Request is larger than ${this.maxRequestBytes} bytes.`,
          ),
          Date.now(),
        );
      } else {
        this.handlePersistentLine(socket, connectionId, line);
      }
      newline = buffer.indexOf("\n");
    }
    if (buffer.length > this.maxRequestBytes) {
      this.writeLine(
        socket,
        createJSONRPCErrorResponse(
          null,
          JSONRPCErrorCode.InvalidRequest,
          `Request is larger than ${this.maxRequestBytes} bytes.`,
        ),
        Date.now(),
      );
      return "";
    }
    return buffer;
  }

  private handlePersistentLine(
    socket: net.Socket,
    connectionId: string,
    line: string,
  ): void {
    if (!line.trim()) {
      return;
    }
    const parsed = parseLine(line);
    if (!parsed.ok) {
      this.writeLine(
        socket,
        createJSONRPCErrorResponse(
          null,
          JSONRPCErrorCode.ParseError,
          "Parse error: expected one JSON-RPC message per line.",
        ),
        Date.now(),
      );
      return;
    }
    const value = parsed.value;
    if (Array.isArray(value) || !isMessage(value)) {
      this.writeLine(
        socket,
        createJSONRPCErrorResponse(
          idOf(value),
          JSONRPCErrorCode.InvalidRequest,
          "Invalid request: expected one JSON-RPC message per line, not a batch.",
        ),
        Date.now(),
      );
      return;
    }
    const message = value;
    if (!isRequest(message)) {
      // A notification, such as notifications/initialized or a cancellation.
      this.emit("message", { data: message, connectionId });
      return;
    }
    // MCP clients number requests per connection (0, 1, 2…), so scope the id to
    // the connection to keep two connections' ids apart in the pending map.
    const originalId = message.id;
    const scopedId = `${connectionId}\u0000${JSON.stringify(originalId)}`;
    if (this.persistentPending.has(scopedId)) {
      this.writeLine(
        socket,
        createJSONRPCErrorResponse(
          originalId,
          JSONRPCErrorCode.InvalidRequest,
          `A request with id ${JSON.stringify(originalId)} is already running.`,
        ),
        Date.now(),
      );
      return;
    }
    this.persistentPending.set(scopedId, {
      socket,
      connectionId,
      originalId,
      started: Date.now(),
    });
    this.emit("message", {
      data: { ...message, id: scopedId },
      connectionId,
    });
  }

  /** Cancels a closed connection's running requests and reports it closed. */
  private closePersistent(connectionId: string): void {
    for (const [scopedId, info] of [...this.persistentPending]) {
      if (info.connectionId === connectionId) {
        this.persistentPending.delete(scopedId);
        this.emit("message", {
          data: createJSONRPCNotification("$/cancelRequest", { id: scopedId }),
        });
      }
    }
    this.emit("connectionClosed", { connectionId });
  }

  /** Writes one response as a line, restoring the client's own id, without closing the socket. */
  private writeLine(
    socket: net.Socket,
    response: JSONRPCResponse,
    started: number,
  ): void {
    let payload: string;
    try {
      payload = JSON.stringify(response, serializeBigInt);
    } catch (error) {
      response = createJSONRPCErrorResponse(
        response.id,
        JSONRPCErrorCode.InternalError,
        `Could not serialize the response: ${(error as Error)?.message ?? error}`,
      );
      payload = JSON.stringify(response);
    }
    if (!socket.destroyed) {
      socket.write(payload + "\n");
    }
    try {
      this.emit("requestHandled", {
        request: null,
        response,
        durationMs: Date.now() - started,
        responseBytes: Buffer.byteLength(payload),
      });
    } catch (error) {
      this.log.warn("CLI request observer failed", error);
    }
  }

  private handleParsed(socket: net.Socket, parsed: Parsed): void {
    if (!parsed.ok) {
      this.respondError(
        socket,
        JSONRPCErrorCode.ParseError,
        "Parse error: expected one JSON-RPC message per line.",
      );
      return;
    }
    const value = parsed.value;
    if (Array.isArray(value)) {
      if (value.length === 0) {
        this.respondError(
          socket,
          JSONRPCErrorCode.InvalidRequest,
          "Invalid request: the batch is empty.",
        );
        return;
      }
      this.handleMessages(socket, value, true);
    } else {
      this.handleMessages(socket, [value], false);
    }
  }

  private handleMessages(
    socket: net.Socket,
    messages: unknown[],
    batch: boolean,
  ): void {
    const exchange = this.createExchange(socket, batch);
    const accepted: JSONRPCRequest[] = [];

    for (const message of messages) {
      const problem = invalidReason(message);
      if (problem) {
        const response = createJSONRPCErrorResponse(
          idOf(message),
          JSONRPCErrorCode.InvalidRequest,
          problem,
        );
        this.addResponse(exchange, null, response, Date.now());
        continue;
      }
      const valid = message as JSONRPCRequest;
      if (isRequest(valid)) {
        if (this.pending.has(valid.id)) {
          const response = createJSONRPCErrorResponse(
            valid.id,
            JSONRPCErrorCode.InvalidRequest,
            `A request with id ${JSON.stringify(valid.id)} is already running.`,
          );
          this.addResponse(exchange, valid, response, Date.now());
          continue;
        }
        const pending = { exchange, request: valid, started: Date.now() };
        exchange.waiting.add(pending);
        this.pending.set(valid.id, pending);
      }
      accepted.push(valid);
    }

    if (exchange.waiting.size > 0) {
      // A client that half-closed to mark the end of its request is still listening.
      if (!socket.readableEnded) {
        socket.once("end", exchange.hangUp);
      }
      socket.once("close", exchange.hangUp);
    }

    // Answers what needs no waiting, such as a batch of notifications, before
    // the requests run, so their responses can't arrive first.
    this.finishIfDone(exchange);

    for (const message of accepted) {
      this.emit("message", { data: message });
    }
  }

  private createExchange(socket: net.Socket, batch: boolean): Exchange {
    const exchange: Exchange = {
      socket,
      batch,
      responses: [],
      waiting: new Set(),
      finished: false,
      hangUp: () => {
        for (const pending of [...exchange.waiting]) {
          const cancel = createJSONRPCNotification("$/cancelRequest", {
            id: pending.request.id,
          });
          this.emit("message", { data: cancel });
        }
      },
    };
    return exchange;
  }

  private respondError(socket: net.Socket, code: number, message: string): void {
    const exchange = this.createExchange(socket, false);
    const response = createJSONRPCErrorResponse(null, code, message);
    this.addResponse(exchange, null, response, Date.now());
    this.finishIfDone(exchange);
  }

  /** Serializes `response` into the exchange, and reports it. */
  private addResponse(
    exchange: Exchange,
    request: JSONRPCRequest | null,
    response: JSONRPCResponse,
    started: number,
  ): void {
    let sent = response;
    let payload: string;
    try {
      payload = JSON.stringify(response, serializeBigInt);
    } catch (error) {
      sent = createJSONRPCErrorResponse(
        response.id,
        JSONRPCErrorCode.InternalError,
        `Could not serialize the response: ${error?.message ?? error}`,
      );
      payload = JSON.stringify(sent);
    }
    exchange.responses.push(payload);
    const event: RequestHandledEvent = {
      request,
      response: sent,
      durationMs: Date.now() - started,
      responseBytes: Buffer.byteLength(payload),
    };
    try {
      this.emit("requestHandled", event);
    } catch (error) {
      this.log.warn("CLI request observer failed", error);
    }
  }

  /** Sends the exchange's responses once no request in it is running. */
  private finishIfDone(exchange: Exchange): void {
    if (exchange.finished || exchange.waiting.size > 0) {
      return;
    }
    exchange.finished = true;
    const socket = exchange.socket;
    socket.off("end", exchange.hangUp);
    socket.off("close", exchange.hangUp);
    if (socket.destroyed) {
      return;
    }
    if (exchange.responses.length === 0) {
      // Only notifications: JSON-RPC sends nothing back.
      socket.end();
    } else if (exchange.batch) {
      socket.end(`[${exchange.responses.join(",")}]\n`);
    } else {
      socket.end(exchange.responses[0] + "\n");
    }
  }
}
