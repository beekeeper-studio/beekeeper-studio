import http from "http";
import crypto from "crypto";
import type { AddressInfo } from "net";
import rawLog from "@bksLogger";
import type { AgentToolDefinition, AgentToolResult } from "../types";

const log = rawLog.scope("LoopbackMcpServer");

/** MCP revisions whose tool calls look the same to this server. */
const SUPPORTED_PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"];
const MAX_BODY_BYTES = 8 * 1024 * 1024;
/**
 * A tool call can wait a long time for a person to approve a query. Agents
 * give up on a call that stays silent (Claude Code: 60 seconds without a
 * response, 5 minutes without progress), so progress is reported while it
 * waits.
 */
const DEFAULT_PROGRESS_INTERVAL_MS = 15_000;

export interface McpToolCall {
  /** The agent's own id for the call when it sends one, otherwise generated. */
  toolCallId: string;
  name: string;
  input: unknown;
  /** Aborted when the agent stops waiting for the result. */
  signal: AbortSignal;
}

export interface McpEndpointOptions {
  /** Shown to the agent as the server name. */
  serverName: string;
  tools: AgentToolDefinition[];
  onToolCall: (call: McpToolCall) => Promise<AgentToolResult>;
}

export interface McpEndpoint {
  url: string;
  /** Sent by the agent as `Authorization: Bearer <token>`. */
  token: string;
  close(): void;
}

type JsonRpcId = string | number;
interface JsonRpcMessage {
  jsonrpc?: string;
  id?: JsonRpcId;
  method?: string;
  params?: any;
}

class JsonRpcError extends Error {
  constructor(public readonly code: number, message: string) {
    super(message);
  }
}

/**
 * A Model Context Protocol server (Streamable HTTP transport, tools only)
 * that listens on the loopback interface. An agent started by the bridge
 * connects to it to reach the tools its client offers; nothing else can,
 * because each endpoint has its own unguessable path and bearer token.
 *
 * Hand-rolled on purpose: the bridge needs four methods of the protocol, and
 * a dependency would be most of the code in this feature.
 */
export class LoopbackMcpServer {
  private server: http.Server | null = null;
  private starting: Promise<void> | null = null;
  private readonly endpoints = new Map<
    string,
    McpEndpointOptions & { token: Buffer }
  >();
  private readonly openResponses = new Map<string, Set<http.ServerResponse>>();

  constructor(
    private readonly options: { progressIntervalMs?: number } = {}
  ) {}

  /** Add an endpoint, starting the server if this is the first one. */
  async register(id: string, options: McpEndpointOptions): Promise<McpEndpoint> {
    await this.ensureStarted();
    const token = crypto.randomBytes(32).toString("base64url");
    this.endpoints.set(id, { ...options, token: Buffer.from(token) });
    const { port } = this.server.address() as AddressInfo;
    return {
      url: `http://127.0.0.1:${port}/mcp/${encodeURIComponent(id)}`,
      token,
      close: () => this.unregister(id),
    };
  }

  /** Remove an endpoint, and stop the server when none are left. */
  private unregister(id: string) {
    this.endpoints.delete(id);
    for (const res of this.openResponses.get(id) ?? []) {
      res.destroy();
    }
    this.openResponses.delete(id);
    if (this.endpoints.size === 0) {
      this.close();
    }
  }

  close() {
    this.endpoints.clear();
    const server = this.server;
    this.server = null;
    this.starting = null;
    if (server) {
      server.close();
      server.closeAllConnections();
    }
  }

  private ensureStarted(): Promise<void> {
    if (this.server?.listening) return Promise.resolve();
    if (!this.starting) {
      this.starting = new Promise<void>((resolve, reject) => {
        const server = http.createServer((req, res) => {
          this.handle(req, res).catch((e) => {
            log.error("Unhandled error in request", e);
            if (!res.headersSent) res.writeHead(500);
            res.end();
          });
        });
        server.once("error", reject);
        // Port 0: the system picks a free port. Loopback only.
        server.listen(0, "127.0.0.1", () => {
          server.off("error", reject);
          this.server = server;
          resolve();
        });
      });
    }
    return this.starting;
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse) {
    const { port } = this.server.address() as AddressInfo;
    // A page in a browser must never reach this server: browsers send an
    // Origin on cross-site requests, and a rebound DNS name shows in Host.
    if (
      req.headers.origin !== undefined ||
      req.headers.host !== `127.0.0.1:${port}`
    ) {
      return this.plain(res, 403);
    }

    const match = /^\/mcp\/([^/?#]+)$/.exec(req.url ?? "");
    const id = match ? decodeURIComponent(match[1]) : undefined;
    const endpoint = id ? this.endpoints.get(id) : undefined;
    if (!endpoint || !this.authorized(req, endpoint.token)) {
      // Same answer for an unknown path and a wrong token.
      return this.plain(res, 401);
    }

    if (req.method !== "POST") {
      // No server-initiated stream and no session to delete.
      res.setHeader("Allow", "POST");
      return this.plain(res, 405);
    }

    let message: JsonRpcMessage;
    try {
      message = JSON.parse(await this.readBody(req));
    } catch (e) {
      return this.json(res, 400, {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Parse error" },
      });
    }

    if (Array.isArray(message) || typeof message?.method !== "string") {
      return this.json(res, 400, {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32600, message: "Invalid request" },
      });
    }

    // Notifications and responses need no answer.
    if (message.id === undefined || message.id === null) {
      return this.plain(res, 202);
    }

    if (message.method === "tools/call") {
      return this.callTool(id, endpoint, message, res);
    }

    try {
      const result = this.dispatch(endpoint, message);
      this.json(res, 200, { jsonrpc: "2.0", id: message.id, result });
    } catch (e) {
      // The agent is told only what this server wrote for it. Anything
      // unexpected is logged here and reported as an internal error.
      const known = e instanceof JsonRpcError ? e : undefined;
      if (!known) log.error("Request failed", e);
      this.json(res, 200, {
        jsonrpc: "2.0",
        id: message.id,
        error: {
          code: known ? known.code : -32603,
          message: known ? known.message : "Internal error",
        },
      });
    }
  }

  private dispatch(endpoint: McpEndpointOptions, message: JsonRpcMessage) {
    switch (message.method) {
      case "initialize": {
        const requested = message.params?.protocolVersion;
        return {
          protocolVersion: SUPPORTED_PROTOCOL_VERSIONS.includes(requested)
            ? requested
            : SUPPORTED_PROTOCOL_VERSIONS[0],
          capabilities: { tools: {} },
          serverInfo: { name: endpoint.serverName, version: "1.0.0" },
        };
      }
      case "ping":
        return {};
      case "tools/list":
        return {
          tools: endpoint.tools.map((tool) => ({
            name: tool.name,
            description: tool.description,
            inputSchema: tool.inputSchema,
          })),
        };
      default:
        throw new JsonRpcError(-32601, `Method not found: ${message.method}`);
    }
  }

  /**
   * Answers over an event stream, so that the wait for a person's approval
   * can be as long as it needs to be.
   */
  private async callTool(
    endpointId: string,
    endpoint: McpEndpointOptions,
    message: JsonRpcMessage,
    res: http.ServerResponse
  ) {
    const name = message.params?.name;
    if (!endpoint.tools.some((tool) => tool.name === name)) {
      return this.json(res, 200, {
        jsonrpc: "2.0",
        id: message.id,
        error: { code: -32602, message: `Unknown tool: ${name}` },
      });
    }

    const meta = message.params?._meta ?? {};
    const progressToken = meta.progressToken;
    const toolCallId =
      typeof meta["claudecode/toolUseId"] === "string"
        ? meta["claudecode/toolUseId"]
        : `call_${crypto.randomUUID()}`;

    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
    });
    // Sends the headers now, whatever happens to the tool call.
    res.write(": waiting\n\n");

    const send = (payload: unknown) => {
      res.write(`event: message\ndata: ${JSON.stringify(payload)}\n\n`);
    };

    let ticks = 0;
    const timer = setInterval(() => {
      if (progressToken === undefined) {
        res.write(": waiting\n\n");
        return;
      }
      send({
        jsonrpc: "2.0",
        method: "notifications/progress",
        params: { progressToken, progress: ++ticks },
      });
    }, this.options.progressIntervalMs ?? DEFAULT_PROGRESS_INTERVAL_MS);

    const abort = new AbortController();
    const open = this.openResponses.get(endpointId) ?? new Set();
    this.openResponses.set(endpointId, open);
    open.add(res);
    res.on("close", () => {
      clearInterval(timer);
      open.delete(res);
      if (!res.writableEnded) abort.abort();
    });

    let result: AgentToolResult;
    try {
      result = await endpoint.onToolCall({
        toolCallId,
        name,
        input: message.params?.arguments ?? {},
        signal: abort.signal,
      });
    } catch (e) {
      result = {
        content: e instanceof Error ? e.message : "The tool call failed.",
        isError: true,
      };
    }

    clearInterval(timer);
    if (res.destroyed) return;
    send({
      jsonrpc: "2.0",
      id: message.id,
      result: {
        content: [{ type: "text", text: result.content }],
        isError: !!result.isError,
      },
    });
    res.end();
  }

  private authorized(req: http.IncomingMessage, token: Buffer): boolean {
    const header = req.headers.authorization ?? "";
    if (!header.startsWith("Bearer ")) return false;
    const given = Buffer.from(header.slice("Bearer ".length));
    return given.length === token.length && crypto.timingSafeEqual(given, token);
  }

  private readBody(req: http.IncomingMessage): Promise<string> {
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      let size = 0;
      req.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_BODY_BYTES) {
          reject(new Error("Request body too large"));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
      req.on("error", reject);
    });
  }

  private plain(res: http.ServerResponse, status: number) {
    res.writeHead(status);
    res.end();
  }

  private json(res: http.ServerResponse, status: number, body: unknown) {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  }
}
