import { EventEmitter } from "./EventEmitter";
import fs from "fs";
import net from "net";
import { isWindowsPipePath } from "./socketPath";
import {
  JSONRPCErrorCode,
  createJSONRPCErrorResponse,
  type JSONRPCRequest,
  type JSONRPCResponse,
} from "json-rpc-2.0";
import { isErrorResponse, isMessage } from "./protocol";

const DEFAULT_MAX_REQUEST_BYTES = 16 * 1024 * 1024;

export interface Logger {
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
}

/** JSON has no bigint; keep it a number when that loses nothing. */
export function serializeBigInt(_key: string, value: unknown): unknown {
  if (typeof value === "bigint") {
    const num = Number(value);
    return Number.isSafeInteger(num) ? num : value.toString();
  }
  return value;
}

function serialize(response: JSONRPCResponse): string {
  try {
    return JSON.stringify(response, serializeBigInt);
  } catch (error) {
    const failed = createJSONRPCErrorResponse(
      response.id,
      JSONRPCErrorCode.InternalError,
      `Could not serialize the response: ${error?.message ?? error}`,
    );
    return JSON.stringify(failed);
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

/** One parsed request line, for RpcServer to answer through `reply`. */
export interface SocketMessageEvent {
  data: unknown;
  /** Null when there is nothing to send back, as for notifications. */
  reply(response: JSONRPCResponse | JSONRPCResponse[] | null): void;
  /** Aborts when the client hangs up before the reply. */
  signal: AbortSignal;
}

/**
 * A connection's first message, before it is answered here. A batch is never
 * shown. Call preventDefault() to take the socket over instead, such as for an
 * MCP client piped through `bks mcp`. `received` is everything read so far,
 * first line included, as utf8 text. After preventDefault() the socket is
 * paused: pipe() or resume() it to read the rest, and stop() still closes it.
 */
export interface StreamEvent {
  message: JSONRPCRequest;
  socket: net.Socket;
  received: string;
  preventDefault(): void;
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
  message: (event: SocketMessageEvent) => void;
  stream: (event: StreamEvent) => void;
}> {
  private server: net.Server | null = null;
  private started = false;
  private readonly sockets = new Set<net.Socket>();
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

  /** Replies go back through each message's `reply`, which knows its socket. */
  postMessage(): void {}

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
        const response = createJSONRPCErrorResponse(
          null,
          JSONRPCErrorCode.InvalidRequest,
          `Request is larger than ${this.maxRequestBytes} bytes.`,
        );
        this.send(socket, response);
        return;
      }
      const newline = buffer.indexOf("\n");
      if (newline === -1) {
        return;
      }
      handled = true;
      const line = buffer.slice(0, newline);
      let message: unknown;
      try {
        message = JSON.parse(line);
      } catch {
        // receive() answers it with a parse error
      }
      let prevented = false;
      if (isMessage(message)) {
        this.emit("stream", {
          message,
          socket,
          received: buffer,
          preventDefault: () => {
            if (prevented) {
              return;
            }
            prevented = true;
            socket.off("data", onData);
            socket.off("end", onEnd);
            // Paused until the handler reads: pipe() resumes it.
            socket.pause();
          },
        });
      }
      if (!prevented) {
        this.receive(socket, line);
      }
    };

    // A client that half-closes without a trailing newline still gets an answer.
    const onEnd = () => {
      if (handled) {
        return;
      }
      handled = true;
      if (buffer.trim()) {
        this.receive(socket, buffer);
      } else {
        socket.end();
      }
    };

    socket.on("data", onData);
    socket.on("end", onEnd);
  }

  private receive(socket: net.Socket, text: string): void {
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      const response = createJSONRPCErrorResponse(
        null,
        JSONRPCErrorCode.ParseError,
        "Parse error",
      );
      this.send(socket, response);
      return;
    }
    const hangUp = new AbortController();
    const abort = () => hangUp.abort();
    // A client that half-closed to mark the end of its request is still listening.
    if (!socket.readableEnded) {
      socket.once("end", abort);
    }
    socket.once("close", abort);
    this.emit("message", {
      data,
      reply: (response) => {
        socket.off("end", abort);
        socket.off("close", abort);
        this.send(socket, response);
      },
      signal: hangUp.signal,
    });
  }

  private send(
    socket: net.Socket,
    response: JSONRPCResponse | JSONRPCResponse[] | null,
  ): void {
    if (socket.destroyed) {
      return;
    }
    if (response === null) {
      socket.end();
      return;
    }
    const responses = Array.isArray(response) ? response : [response];
    for (const item of responses) {
      if (
        isErrorResponse(item) &&
        item.error.code === JSONRPCErrorCode.InternalError
      ) {
        this.log.error("CLI request failed", item.error.message);
      }
    }
    const payloads = responses.map(serialize);
    if (Array.isArray(response)) {
      socket.end(`[${payloads.join(",")}]\n`);
    } else {
      socket.end(payloads[0] + "\n");
    }
  }
}
