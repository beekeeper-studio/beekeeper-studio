import { EventEmitter } from "./EventEmitter";
import fs from "fs";
import net from "net";
import { isWindowsPipePath } from "./socketPath";
import {
  type Disposable,
  type Notification,
  type Reply,
  type Request,
  isRequest,
} from "./protocol";

const DEFAULT_MAX_REQUEST_BYTES = 16 * 1024 * 1024;

/** What the port reports after answering one request. */
export interface RequestHandledEvent {
  /** Null when the request line was not valid JSON. */
  request: Request | null;
  response: Reply;
  durationMs: number;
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
 * Takes over a connection that opened with a JSON-RPC 2.0 message, such as an
 * MCP client piped through `bks mcp`. `received` is everything read so far,
 * first line included, as utf8 text. The socket is paused: pipe() or
 * resume() it to read the rest.
 */
export type StreamHandler = (socket: net.Socket, received: string) => void;

/** Whether `line` is a JSON-RPC 2.0 message. bks requests never carry "jsonrpc". */
function isJsonRpc(line: string): boolean {
  try {
    return JSON.parse(line)?.jsonrpc === "2.0";
  } catch {
    return false;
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

interface Response {
  socket: net.Socket;
  reply: Reply;
  request: Request | null;
  started: number;
}

interface PendingRequest {
  socket: net.Socket;
  request: Request;
  started: number;
  hangUp: () => void;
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
  message: (event: { data: Request | Notification }) => void;
  requestHandled: (event: RequestHandledEvent) => void;
}> {
  private server: net.Server | null = null;
  private started = false;
  private readonly sockets = new Set<net.Socket>();
  private readonly pending = new Map<string, PendingRequest>();
  private streamHandler: StreamHandler | null = null;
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
   * Hands connections that open with a JSON-RPC 2.0 message to `handler`
   * instead of answering them as bks requests. The handler owns the socket
   * from then on, and stop() still closes it. Without a handler such a line
   * gets the usual usage error.
   */
  onStream(handler: StreamHandler): Disposable {
    this.streamHandler = handler;
    return {
      dispose: () => {
        if (this.streamHandler === handler) {
          this.streamHandler = null;
        }
      },
    };
  }

  /** Called by RpcServer with each response. */
  postMessage(message: unknown): void {
    const response = message as Reply;
    const pending = this.pending.get(response.id);
    if (!pending) {
      return;
    }
    this.pending.delete(response.id);
    pending.socket.off("end", pending.hangUp);
    pending.socket.off("close", pending.hangUp);

    const reply: Reply = { ...response };
    if (reply.type === "error") {
      if (reply.errorName === "UnknownMethodError") {
        reply.errorCode = "USAGE";
      } else if (
        reply.errorName !== "CliError" &&
        reply.errorName !== "CancelError"
      ) {
        this.log.error("CLI request failed", reply.error);
        reply.errorCode = "INTERNAL";
      }
    }
    this.respond({
      socket: pending.socket,
      reply,
      request: pending.request,
      started: pending.started,
    });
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
        const error = `Request is larger than ${this.maxRequestBytes} bytes.`;
        this.respondUsageError(socket, error);
        return;
      }
      const newline = buffer.indexOf("\n");
      if (newline === -1) {
        return;
      }
      handled = true;
      const line = buffer.slice(0, newline);
      const streamHandler = this.streamHandler;
      if (streamHandler && isJsonRpc(line)) {
        socket.off("data", onData);
        socket.off("end", onEnd);
        // Paused until the handler reads: pipe() resumes it.
        socket.pause();
        streamHandler(socket, buffer);
        return;
      }
      this.handleLine(socket, line);
    };

    // A client that half-closes without a trailing newline still gets an answer.
    const onEnd = () => {
      if (handled) {
        return;
      }
      handled = true;
      if (buffer.trim()) {
        this.handleLine(socket, buffer);
      } else {
        socket.end();
      }
    };

    socket.on("data", onData);
    socket.on("end", onEnd);
  }

  private handleLine(socket: net.Socket, line: string): void {
    let message: Request | Notification;

    try {
      message = JSON.parse(line);
    } catch {
      this.respondUsageError(
        socket,
        "Malformed CLI request: expected one JSON object per line.",
      );
      return;
    }

    if (typeof message?.name !== "string") {
      this.respondUsageError(
        socket,
        "Malformed CLI request: expected a request message.",
      );
      return;
    }

    if (isRequest(message)) {
      if (this.pending.has(message.id)) {
        this.respondUsageError(
          socket,
          `A request with id ${message.id} is already running.`,
        );
        return;
      }

      const pending = {
        socket,
        request: message,
        started: Date.now(),
        hangUp: () => {
          this.emit("message", {
            data: { name: "$/cancel", args: { id: message.id } },
          });
        },
      };

      // A client that half-closed to mark the end of its request is still listening.
      if (!socket.readableEnded) {
        socket.once("end", pending.hangUp);
      }
      socket.once("close", pending.hangUp);

      this.pending.set(message.id, pending);
      this.emit("message", { data: message });
    } else {
      // end here cause this is notification
      socket.end();
      this.emit("message", { data: message });
    }
  }

  private respondUsageError(socket: net.Socket, error: string): void {
    const reply: Reply = {
      id: null,
      type: "error",
      error,
      errorCode: "USAGE",
    };
    this.respond({
      socket,
      reply,
      request: null,
      started: Date.now(),
    });
  }

  private respond(outgoing: Response): void {
    const reply = outgoing.reply;
    let response = reply;
    let payload: string;
    try {
      payload = JSON.stringify(response, serializeBigInt);
    } catch (error) {
      response = {
        id: reply.id,
        type: "error",
        error: `Could not serialize the response: ${error?.message ?? error}`,
        errorCode: "INTERNAL",
      };
      payload = JSON.stringify(response);
    }
    if (!outgoing.socket.destroyed) {
      outgoing.socket.end(payload + "\n");
    }
    const event: RequestHandledEvent = {
      request: outgoing.request,
      response,
      durationMs: Date.now() - outgoing.started,
      responseBytes: Buffer.byteLength(payload),
    };
    try {
      this.emit("requestHandled", event);
    } catch (error) {
      this.log.warn("CLI request observer failed", error);
    }
  }
}
