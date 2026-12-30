import { EventEmitter } from "./EventEmitter";
import net from "net";
import {
  createJSONRPCErrorResponse,
  type JSONRPCRequest,
  type JSONRPCResponse,
} from "json-rpc-2.0";
import { RpcErrorCode, isResponse, type ErrorData } from "./protocol";
import { defaultCliSocketPath } from "./socketPath";

function ignoreError(): void { }

/** One request over its own connection. Always ends in exactly one reply. */
class SocketExchange {
  private readonly socket: net.Socket;
  private buffer = "";
  private finished = false;

  constructor(
    private readonly port: SocketClientPort,
    socketPath: string,
    private readonly message: JSONRPCRequest,
  ) {
    this.socket = net.createConnection(socketPath);
  }

  start(): void {
    this.socket.setEncoding("utf8");
    this.socket.on("connect", this.handleConnect.bind(this));
    this.socket.on("data", this.handleData.bind(this));
    this.socket.on("end", this.handleEnd.bind(this));
    this.socket.on("error", this.handleError.bind(this));
  }

  private handleConnect(): void {
    this.socket.write(JSON.stringify(this.message) + "\n");
  }

  private handleData(chunk: string): void {
    this.buffer += chunk;
    const newline = this.buffer.indexOf("\n");
    if (newline !== -1) {
      this.handleLine(this.buffer.slice(0, newline));
    }
  }

  private handleEnd(): void {
    if (this.buffer.trim()) {
      this.handleLine(this.buffer);
      return;
    }
    const error = "Beekeeper Studio closed the connection without replying.";
    const transportError = createJSONRPCErrorResponse(
      this.message.id,
      RpcErrorCode.TransportError,
      error,
    );
    this.finish(transportError);
  }

  private handleError(error: NodeJS.ErrnoException): void {
    // The socket's code (ENOENT, ECONNREFUSED, ...) tells "app not running" apart
    const data: ErrorData = { name: error.name };
    if (error.code) data.code = error.code;
    const transportError = createJSONRPCErrorResponse(
      this.message.id,
      RpcErrorCode.TransportError,
      error.message,
      data,
    );
    this.finish(transportError);
  }

  private handleLine(line: string): void {
    let response: unknown;

    try {
      response = JSON.parse(line);
    } catch {
      const error = "Beekeeper Studio sent a reply that is not valid JSON.";
      const transportError = createJSONRPCErrorResponse(
        this.message.id,
        RpcErrorCode.TransportError,
        error,
      );
      this.finish(transportError);
      return;
    }

    if (!isResponse(response)) {
      const error = "Beekeeper Studio sent an unexpected reply.";
      const transportError = createJSONRPCErrorResponse(
        this.message.id,
        RpcErrorCode.TransportError,
        error,
      );
      this.finish(transportError);
      return;
    }

    // An error the server could not tie to a request (a parse error, say) has a null id; it is still the answer to this one.
    if (response.id !== this.message.id) {
      if (response.id === null && "error" in response) {
        this.finish({ ...response, id: this.message.id });
        return;
      }
      const error = "Beekeeper Studio sent a reply to another request.";
      const transportError = createJSONRPCErrorResponse(
        this.message.id,
        RpcErrorCode.TransportError,
        error,
      );
      this.finish(transportError);
      return;
    }

    this.finish(response);
  }

  private finish(response: JSONRPCResponse): void {
    if (this.finished) {
      return;
    }
    this.finished = true;
    this.socket.destroy();
    this.port.receive(response);
  }
}

/** A port adapter that lets RpcClient send requests over a local socket. */
export class SocketClientPort extends EventEmitter<{
  message: (event: { data: JSONRPCResponse }) => void;
}> {
  constructor(private readonly socketPath: string = defaultCliSocketPath()) {
    super();
  }

  postMessage(message: unknown): void {
    const outgoing = message as JSONRPCRequest;
    if (!("id" in outgoing)) {
      // A notification gets no response: send it and hang up.
      const socket = net.createConnection(this.socketPath);
      // A lost notification has nobody to report to
      socket.on("error", ignoreError);
      socket.end(JSON.stringify(outgoing) + "\n");
      return;
    }
    const exchange = new SocketExchange(
      this,
      this.socketPath,
      outgoing as JSONRPCRequest,
    );
    exchange.start();
  }

  /** Hands a response to RpcClient, as if it came in over a port. */
  receive(response: JSONRPCResponse): void {
    this.emit("message", { data: response });
  }
}
