import type net from "net";
import stream from "stream";
import type { ZodObject } from "zod";
import type {
  McpServer,
  ToolAnnotations,
} from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import type { Logger } from "./SocketServerPort";

/** The MCP client a tool call came from. */
export interface McpCaller {
  /** One per socket. */
  id: string;
  name: string;
}

/** How a method is offered to MCP clients as a tool. The agent gets text as it is, and anything else as JSON. */
export interface McpTool {
  name: string;
  title: string;
  description: string;
  inputSchema: ZodObject;
  annotations: ToolAnnotations;
}

export interface McpOptions {
  serverInfo: ConstructorParameters<typeof McpServer>[0];
  /** Sent to agents when they connect, to explain how to use the tools. */
  instructions?: string;
  /**
   * Largest MCP message, in bytes.
   * @default 16 MiB
   */
  sizeLimit?: number;
  /** @default the console */
  logger?: Logger;
}

/** MCP's stdio framing over a socket handed over by SocketServerPort. Owns the socket: closing the transport closes it. */
export class SocketServerTransport extends StdioServerTransport {
  constructor(
    private readonly socket: net.Socket,
    received: string,
    maxBufferSize: number,
  ) {
    // The socket is in utf8 mode and partly read, while the SDK expects all the bytes.
    const input = new stream.PassThrough();
    input.write(received);
    socket.once("close", () => input.destroy());
    super(socket.pipe(input), socket, { maxBufferSize });
  }

  async close(): Promise<void> {
    await super.close();
    this.socket.destroySoon();
  }
}

/** The code, the message, then what to do about it, preferring the hint written for agents. */
export function describeError(error: unknown): string {
  const data = (error as { data?: Record<string, unknown> })?.data ?? {};
  const message = (error as Error)?.message ?? String(error);
  const lines = [
    typeof data.code === "string"
      ? `Error (${data.code}): ${message}`
      : `Error: ${message}`,
  ];
  const hint = data.mcpHint ?? data.hint;
  if (typeof hint === "string") {
    lines.push(hint);
  }
  return lines.join("\n");
}
