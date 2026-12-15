import net from "net";
import type { Readable, Writable } from "stream";
import {
  CLIENT_INFO_META_KEY,
  McpServer,
  type CallToolResult,
  type Implementation,
  type ServerContext,
} from "@modelcontextprotocol/server";
import {
  StdioServerTransport,
  serveStdio,
} from "@modelcontextprotocol/server/stdio";
import { Client, SdkError, SdkErrorCode } from "@modelcontextprotocol/client";
import { CliError } from "@beekeeperstudio/client";
import { describeError } from "@beekeeperstudio/rpc";
import { tools } from "./mcpTools";
import globals from "@/common/globals";
// eslint-disable-next-line no-restricted-imports -- an image, which the bundle inlines
import icon from "../../public/icons/png/64x64.png?inline";

export interface McpServeOptions {
  socketPath: string;
  /** Version of bks, told to the agent. */
  version: string;
  /** @default process.stdin */
  stdin?: Readable;
  /** @default process.stdout */
  stdout?: Writable;
  /** Closes the connection, as closing stdin does. */
  signal?: AbortSignal;
}

function connect(socketPath: string): Promise<net.Socket> {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection(socketPath);
    socket.once("error", reject);
    socket.once("connect", () => {
      socket.off("error", reject);
      resolve(socket);
    });
  });
}

function failure(error: unknown): CallToolResult {
  return { isError: true, content: [{ type: "text", text: describeError(error) }] };
}

/**
 * `bks mcp`: serves the app's tools to an agent on stdin and stdout, and
 * passes each call on to the app over its socket. The agent keeps its tools
 * while the app is closed; calls fail until it is open again.
 *
 * Resolves once the agent closes the connection.
 */
export async function serveMcp(options: McpServeOptions): Promise<void> {
  const stdin = options.stdin ?? process.stdin;
  const stdout = options.stdout ?? process.stdout;
  let app: Promise<Client> | undefined;

  function connectApp(agent: Implementation): Promise<Client> {
    if (app) {
      return app;
    }
    const connecting = (async () => {
      const socket = await connect(options.socketPath).catch(() => {
        throw new CliError(
          "NOT_RUNNING",
          `Beekeeper Studio is not running (or is still starting up): nothing is listening on ${options.socketPath}.`,
          { mcpHint: "Ask the user to open Beekeeper Studio, then call the tool again." },
        );
      });
      // The app names the client after the agent when it asks the user for approval.
      const client = new Client(agent);
      client.onclose = () => {
        socket.destroy();
        if (app === connecting) {
          app = undefined;
        }
      };
      try {
        // The agent already holds the size limit on what it reads.
        await client.connect(
          new StdioServerTransport(socket, socket, { maxBufferSize: Infinity }),
        );
        return client;
      } catch (error) {
        socket.destroy();
        throw error;
      }
    })();
    app = connecting;
    connecting.catch(() => {
      if (app === connecting) {
        app = undefined;
      }
    });
    return connecting;
  }

  async function callApp(
    name: string,
    args: unknown,
    ctx: ServerContext,
    agent: Implementation,
  ): Promise<CallToolResult> {
    let client: Client;
    try {
      client = await connectApp(agent);
    } catch (error) {
      return failure(error);
    }
    try {
      return await client.callTool(
        { name, arguments: args as Record<string, unknown> },
        {
          signal: ctx.mcpReq.signal,
          // Calls can wait on the user in the app, and the agent keeps its own timeout. The longest a timer can wait.
          timeout: 2 ** 31 - 1,
        },
      );
    } catch (error) {
      if (error instanceof SdkError && error.code === SdkErrorCode.ConnectionClosed) {
        return failure(
          new CliError(
            "APP_CLOSED",
            "Beekeeper Studio closed before the call was answered.",
            { mcpHint: "Call the tool again once Beekeeper Studio is open." },
          ),
        );
      }
      return failure(error);
    }
  }

  const ended = Promise.withResolvers<void>();
  // The agent hangs up by closing stdin, or by going away so that stdout fails.
  const transport = new (class extends StdioServerTransport {
    async close() {
      await super.close();
      ended.resolve();
    }
  })(stdin, stdout, { maxBufferSize: globals.cli.mcp.maxBufferSize });

  const handle = serveStdio(
    () => {
      const server = new McpServer(
        {
          name: "beekeeper-studio",
          title: "Beekeeper Studio",
          description: globals.cli.mcp.description,
          version: options.version,
          websiteUrl: "https://beekeeperstudio.io",
          icons: [{ src: icon, mimeType: "image/png", sizes: ["64x64"] }],
        },
        {
          capabilities: { tools: { listChanged: false } },
          instructions: globals.cli.mcp.instructions,
        },
      );
      for (const { name, ...config } of Object.values(tools)) {
        const tool = { ...config, inputSchema: config.inputSchema.strict() };
        server.registerTool(name, tool, (args: unknown, ctx: ServerContext) => {
          const agent = ctx.mcpReq.envelope?.[CLIENT_INFO_META_KEY] ??
            // For clients older than 2026-07-28
            server.server.getClientVersion() ?? { name: "MCP client", version: "" };
          return callApp(name, args, ctx, agent);
        });
      }
      return server;
    },
    { transport },
  );

  const hangUp = () => handle.close();
  options.signal?.addEventListener("abort", hangUp, { once: true });
  if (options.signal?.aborted) {
    hangUp();
  }
  await ended.promise;
  options.signal?.removeEventListener("abort", hangUp);
  await app?.then((client) => client.close(), () => {});
}
