import type net from "net";
import { PassThrough } from "stream";
import { JSONRPC, type JSONRPCRequest } from "json-rpc-2.0";
import {
  CLIENT_INFO_META_KEY,
  McpServer,
  type CallToolResult,
  type ServerContext,
} from "@modelcontextprotocol/server";
import {
  StdioServerTransport,
  serveStdio,
} from "@modelcontextprotocol/server/stdio";
import { METHODS, isErrorResponse, isRequest } from "@beekeeperstudio/rpc";
import {
  fromErrorObject,
  serializeBigInt,
} from "@beekeeperstudio/rpc/internal";
import rawLog from "@bksLogger";
import globals from "@/common/globals";
import { getConnectedStates } from "@/handlers/handlerState";
import icon from "../../../../public/icons/png/64x64.png?inline";
import type { CliServer } from "../CliServer";
import type { CliRequestContext } from "../types";
import { describeError } from "./errors";
import { tools } from "./tools";

const log = rawLog.scope("McpBridge");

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
class SocketServerTransport extends StdioServerTransport {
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

/** Serves MCP on a `bks mcp` connection, running each tool call as a CLI request. */
export function createMcpBridge(cliServer: CliServer) {
  return (socket: net.Socket, received: string): void => {
    const id = crypto.randomUUID();

    socket.once("close", () => {
      for (const connectionState of getConnectedStates()) {
        const client = connectionState.findMcpClient(id);
        if (client) {
          cliServer.revokeClient(client.token);
        }
      }
    });

    serveStdio(
      () => {
        const server = new McpServer(
          {
            name: "beekeeper-studio",
            title: "Beekeeper Studio",
            description: globals.mcp.description,
            version: cliServer.options.appVersion,
            websiteUrl: "https://beekeeperstudio.io",
            icons: [{ src: icon, mimeType: "image/png", sizes: ["64x64"] }],
          },
          {
            capabilities: { tools: { listChanged: false } },
            instructions: globals.mcp.instructions,
          },
        );

        for (const { method, name, ...config } of tools) {
          server.registerTool(
            name,
            config,
            async (
              args: unknown,
              ctx: ServerContext,
            ): Promise<CallToolResult> => {
              const client =
                ctx.mcpReq.envelope?.[CLIENT_INFO_META_KEY] ??
                // For clients older than 2026-07-28
                server.server.getClientVersion();
              try {
                const request: JSONRPCRequest = {
                  jsonrpc: JSONRPC,
                  id: `mcp_${crypto.randomUUID()}`,
                  method,
                  params: args,
                };
                const context: Partial<CliRequestContext> = {
                  mcp: {
                    id,
                    name:
                      client?.title?.trim() ||
                      client?.name?.trim() ||
                      "MCP client",
                  },
                };
                const response = await cliServer.handleRequest(request, {
                  signal: ctx.mcpReq.signal,
                  context,
                });
                if (isErrorResponse(response)) {
                  throw fromErrorObject(response.id, response.error);
                }
                // Methods that only do something have nothing to return.
                const output = response.result ?? "Done.";
                const text =
                  typeof output === "string"
                    ? output
                    : JSON.stringify(output, serializeBigInt);
                return { content: [{ type: "text", text }] };
              } catch (error) {
                return {
                  isError: true,
                  content: [{ type: "text", text: describeError(error) }],
                };
              }
            },
          );
        }

        return server;
      },
      {
        transport: new SocketServerTransport(socket, received),
        onerror: (error) => log.warn("MCP connection error", error.message),
      },
    );
  };
}
