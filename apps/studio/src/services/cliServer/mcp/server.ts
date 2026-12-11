import type net from "net";
import { PassThrough } from "stream";
import type { JSONRPCRequest } from "json-rpc-2.0";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { METHODS, isRequest } from "@beekeeperstudio/rpc";

/**
 * Whether a connection's first message is from an MCP client, rather than a
 * `bks` command. `bks` uses the methods in METHODS; an MCP client opens with a
 * request for anything else (initialize on the 2025 revisions, server/discover
 * or any request on 2026-07-28). Used as SocketServerPort's stream matcher.
 */
export function isMcpRequest(message: JSONRPCRequest): boolean {
  return (
    isRequest(message) &&
    !(METHODS as readonly string[]).includes(message.method)
  );
}

/** MCP's stdio framing over a `bks mcp` connection. Owns the socket: closing the transport closes it. */
export class SocketServerTransport extends StdioServerTransport {
  constructor(
    private readonly socket: net.Socket,
    received: string,
  ) {
    // The socket is in utf8 mode and partly read, while the SDK expects all the bytes.
    const input = new PassThrough();
    input.write(received);
    socket.once("close", () => input.destroy());
    super(socket.pipe(input), socket, { maxBufferSize: 16 * 1024 * 1024 });
  }

  async close(): Promise<void> {
    await super.close();
    this.socket.destroySoon();
  }
}
