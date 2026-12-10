import net from "net";
import {
  JSONRPC,
  JSONRPCErrorCode,
  createJSONRPCErrorResponse,
  isJSONRPCID,
  type JSONRPCRequest,
  type JSONRPCResponse,
} from "json-rpc-2.0";
import { isMessage, isRequest } from "@beekeeperstudio/rpc";
import { UnknownMethodError, errorResponse } from "@beekeeperstudio/rpc/internal";
import rawLog from "@bksLogger";
import { getConnectedStates } from "@/handlers/handlerState";
import { McpSession, type McpMethodRunner } from "./session";
import {
  callToolResult,
  discoverResult,
  initializeResult,
  listToolsResult,
} from "./handlers";

const log = rawLog.scope("McpServer");

const DEFAULT_MAX_REQUEST_BYTES = 16 * 1024 * 1024;

/** The MCP protocol methods this server answers. */
const METHODS = ["initialize", "server/discover", "tools/list", "tools/call", "ping"];

/** JSON has no bigint; keep it a number when that loses nothing. */
function serializeBigInt(_key: string, value: unknown): unknown {
  if (typeof value === "bigint") {
    const num = Number(value);
    return Number.isSafeInteger(num) ? num : value.toString();
  }
  return value;
}

/** Whether the app still holds a CLI approval for the token. */
function approvedInApp(token: string): boolean {
  return getConnectedStates().some((connectionState) =>
    connectionState.cliClients.some((client) => client.token === token),
  );
}

export interface McpServerOptions {
  /** Answers the CLI methods a tool call makes. CliServer is one. */
  runner: McpMethodRunner;
  /** Reported to the client in initialize's serverInfo. */
  appVersion: string;
  /** See DEFAULT_APPROVAL_WAIT_MS. */
  approvalWaitMs?: number;
  /** Whether the app still holds the approval for `token`. Defaults to the app's clients. */
  isApproved?: (token: string) => boolean;
  /** A request line longer than this is rejected. */
  maxRequestBytes?: number;
}

/**
 * Serves the MCP protocol to `bks mcp` connections over the CLI socket. It is a
 * SocketServerPort stream handler: the port hands it a socket whose first
 * message is an MCP request, and this answers newline-delimited JSON-RPC on
 * that socket, one connection to one session, until the socket closes.
 *
 * MCP is a client of the CLI server, not part of it: every tool call runs its
 * CLI method through `runner.handleRequest` — the same receive hooks, token and
 * permission checks and audit log as a `bks` command. The handshake, tools/list
 * and tools/call themselves never touch that path, so the CLI server needs no
 * MCP-specific branches, and the model never holds a token.
 */
export class McpServer {
  private readonly runner: McpMethodRunner;
  private readonly appVersion: string;
  private readonly approvalWaitMs?: number;
  private readonly isApproved: (token: string) => boolean;
  private readonly maxRequestBytes: number;

  constructor(options: McpServerOptions) {
    this.runner = options.runner;
    this.appVersion = options.appVersion;
    this.approvalWaitMs = options.approvalWaitMs;
    this.isApproved = options.isApproved ?? approvedInApp;
    this.maxRequestBytes = options.maxRequestBytes ?? DEFAULT_MAX_REQUEST_BYTES;
  }

  /** A SocketServerPort stream handler: takes over one MCP connection. */
  handleConnection = (socket: net.Socket, received: string): void => {
    const session = new McpSession({
      runner: this.runner,
      isApproved: this.isApproved,
      approvalWaitMs: this.approvalWaitMs,
    });
    // Aborted when the socket closes, so an in-flight tool call stops.
    const lifetime = new AbortController();
    let buffer = "";
    let closed = false;

    const close = () => {
      if (closed) {
        return;
      }
      closed = true;
      lifetime.abort();
      session.dispose();
    };

    const write = (response: JSONRPCResponse) => {
      if (socket.destroyed) {
        return;
      }
      let payload: string;
      try {
        payload = JSON.stringify(response, serializeBigInt);
      } catch (error) {
        payload = JSON.stringify(
          createJSONRPCErrorResponse(
            response.id,
            JSONRPCErrorCode.InternalError,
            `Could not serialize the response: ${error?.message ?? error}`,
          ),
        );
      }
      socket.write(payload + "\n");
    };

    const onData = (chunk: string) => {
      buffer += chunk;
      if (buffer.length > this.maxRequestBytes) {
        write(
          createJSONRPCErrorResponse(
            null,
            JSONRPCErrorCode.InvalidRequest,
            `Request is larger than ${this.maxRequestBytes} bytes.`,
          ),
        );
        buffer = "";
        socket.end();
        return;
      }
      let newline = buffer.indexOf("\n");
      while (newline !== -1) {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        this.handleLine(line, session, lifetime.signal, write);
        newline = buffer.indexOf("\n");
      }
    };

    socket.setEncoding("utf8");
    socket.on("data", onData);
    // The client half-closed its writing side (bks mcp ended): close ours too.
    socket.once("end", () => socket.end());
    socket.once("close", close);
    socket.once("error", (error) => {
      log.warn("MCP connection error", error?.message ?? error);
      close();
    });

    // The port paused the socket and handed over what it already read.
    onData(received);
    socket.resume();
  };

  private handleLine(
    line: string,
    session: McpSession,
    signal: AbortSignal,
    write: (response: JSONRPCResponse) => void,
  ): void {
    if (!line.trim()) {
      return;
    }
    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch {
      write(
        createJSONRPCErrorResponse(
          null,
          JSONRPCErrorCode.ParseError,
          "Parse error: expected one JSON-RPC message per line.",
        ),
      );
      return;
    }
    if (Array.isArray(value) || !isMessage(value)) {
      const id = isJSONRPCID((value as { id?: unknown })?.id)
        ? (value as JSONRPCRequest).id
        : null;
      write(
        createJSONRPCErrorResponse(
          id,
          JSONRPCErrorCode.InvalidRequest,
          "Invalid request: expected one JSON-RPC message per line, not a batch.",
        ),
      );
      return;
    }
    const message = value;
    if (!isRequest(message)) {
      // A notification, such as notifications/initialized or notifications/cancelled.
      return;
    }
    this.dispatch(message, session, signal).then(write, (error) =>
      write(errorResponse(message.id, error)),
    );
  }

  private async dispatch(
    request: JSONRPCRequest,
    session: McpSession,
    signal: AbortSignal,
  ): Promise<JSONRPCResponse> {
    try {
      const result = await this.run(request, session, signal);
      return { jsonrpc: JSONRPC, id: request.id, result: result ?? null };
    } catch (error) {
      return errorResponse(request.id, error);
    }
  }

  private run(
    request: JSONRPCRequest,
    session: McpSession,
    signal: AbortSignal,
  ): Promise<unknown> | unknown {
    switch (request.method) {
      case "initialize":
        return initializeResult(request.params as never, session, this.appVersion);
      case "server/discover":
        return discoverResult();
      case "tools/list":
        return listToolsResult();
      case "tools/call":
        return callToolResult(session, request.params as never, signal);
      case "ping":
        return {};
      default:
        throw new UnknownMethodError(request.method, METHODS);
    }
  }
}
