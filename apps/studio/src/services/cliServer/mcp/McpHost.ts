import type net from "net";
import { PassThrough } from "stream";
import {
  serveStdio,
  StdioServerTransport,
} from "@modelcontextprotocol/server/stdio";
import { METHODS, isRequest } from "@beekeeperstudio/rpc";
import type { JSONRPCRequest } from "json-rpc-2.0";
import { getConnectedStates } from "@/handlers/handlerState";
import { createMcpServer, type CreateMcpServerOptions } from "./server";
import { McpSession, type McpMethodRunner } from "./session";

interface McpHostLogger {
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
}

export interface McpHostOptions extends CreateMcpServerOptions {
  /** Runs the CLI methods the tools call. CliServer is one. */
  runner: McpMethodRunner;
  /** How long a tool call waits for the user to answer an approval request. */
  approvalWaitMs?: number;
  log?: McpHostLogger;
}

/**
 * Whether the first message on a CLI socket connection comes from an MCP
 * client, for SocketServerPort.onStream. bks requests use the methods in
 * METHODS. An MCP client opens with a request for anything else: `initialize`
 * on the 2025 revisions, `server/discover` or any request on 2026-07-28.
 */
export function isMcpRequest(message: JSONRPCRequest): boolean {
  return (
    isRequest(message) &&
    !(METHODS as readonly string[]).includes(message.method)
  );
}

function isApprovedInApp(token: string): boolean {
  return getConnectedStates().some((state) =>
    state.cliClients.some((client) => client.token === token),
  );
}

/**
 * Serves MCP to `bks mcp`, which pipes an agent's stdin and stdout to the CLI
 * socket. Each connection is one MCP session, with its own approvals, that
 * ends when the connection closes.
 */
export class McpHost {
  private readonly closers = new Set<() => Promise<void>>();

  constructor(private readonly options: McpHostOptions) {
    this.serve = this.serve.bind(this);
  }

  /**
   * Takes over a socket that SocketServerPort handed over. `received` is what
   * it read before it saw the connection was MCP.
   */
  serve(socket: net.Socket, received: string): void {
    const { log } = this.options;
    const session = new McpSession({
      runner: this.options.runner,
      isApproved: isApprovedInApp,
      approvalWaitMs: this.options.approvalWaitMs,
    });
    // The socket reads text; the transport wants bytes, starting with what was already read.
    const input = new PassThrough();
    input.write(received);
    socket.pipe(input);
    const connection = serveStdio(
      () => createMcpServer(session, this.options),
      {
        transport: new StdioServerTransport(input, socket),
        onerror: (error) => log?.warn(`MCP: ${error.message}`),
      },
    );
    log?.info("MCP client connected");

    let closed = false;
    const close = async () => {
      if (closed) {
        return;
      }
      closed = true;
      this.closers.delete(close);
      session.dispose();
      await connection.close();
      // The client closed its side, or is gone: nothing more will be read, so finish ours.
      if (!socket.destroyed) {
        socket.end();
      }
      log?.info("MCP client disconnected");
    };
    this.closers.add(close);
    socket.once("end", close);
    socket.once("close", close);
  }

  /** Ends every MCP session, revoking what each was approved for. */
  async dispose(): Promise<void> {
    await Promise.all([...this.closers].map((close) => close()));
  }
}
