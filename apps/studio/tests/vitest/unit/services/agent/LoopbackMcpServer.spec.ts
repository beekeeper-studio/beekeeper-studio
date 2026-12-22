// @vitest-environment node
import { describe, it, expect, afterEach, vi } from "vitest";
import http from "http";
import { LoopbackMcpServer, type McpEndpoint, type McpToolCall } from "@/services/agent/mcp/LoopbackMcpServer";
import type { AgentToolResult } from "@/services/agent/types";

const tools = [
  {
    name: "run_query",
    description: "Run a query",
    inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] },
  },
];

interface RawResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}

/** A bare HTTP request, so the test controls every header. */
function request(
  url: string,
  options: { method?: string; headers?: Record<string, string>; body?: unknown } = {}
): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method: options.method ?? "POST", headers: options.headers }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => (body += chunk));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on("error", reject);
    if (options.body !== undefined) {
      req.write(typeof options.body === "string" ? options.body : JSON.stringify(options.body));
    }
    req.end();
  });
}

function sseMessages(body: string): any[] {
  return body
    .split("\n")
    .filter((line) => line.startsWith("data: "))
    .map((line) => JSON.parse(line.slice("data: ".length)));
}

describe("LoopbackMcpServer", () => {
  let server: LoopbackMcpServer;

  afterEach(() => server?.close());

  async function setup(
    onToolCall: (call: McpToolCall) => Promise<AgentToolResult> = async () => ({ content: "ok" }),
    progressIntervalMs?: number
  ) {
    server = new LoopbackMcpServer({ progressIntervalMs });
    const endpoint = await server.register("session-1", { serverName: "beekeeper", tools, onToolCall });
    const rpc = (method: string, params?: unknown, id: number | undefined = 1) =>
      request(endpoint.url, {
        headers: { Authorization: `Bearer ${endpoint.token}`, "Content-Type": "application/json" },
        body: { jsonrpc: "2.0", id, method, params },
      });
    return { endpoint, rpc };
  }

  it("listens on the loopback interface only", async () => {
    const { endpoint } = await setup();
    expect(endpoint.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/mcp\/session-1$/);
  });

  it("answers initialize with a protocol version it supports", async () => {
    const { rpc } = await setup();

    const known = JSON.parse((await rpc("initialize", { protocolVersion: "2025-06-18" })).body);
    expect(known.result).toMatchObject({
      protocolVersion: "2025-06-18",
      capabilities: { tools: {} },
      serverInfo: { name: "beekeeper" },
    });

    const unknown = JSON.parse((await rpc("initialize", { protocolVersion: "2099-01-01" })).body);
    expect(unknown.result.protocolVersion).toBe("2025-11-25");
  });

  it("lists the tools it was given", async () => {
    const { rpc } = await setup();
    const response = JSON.parse((await rpc("tools/list")).body);
    expect(response).toEqual({ jsonrpc: "2.0", id: 1, result: { tools } });
  });

  it("accepts notifications without answering them", async () => {
    const { endpoint } = await setup();
    const response = await request(endpoint.url, {
      headers: { Authorization: `Bearer ${endpoint.token}` },
      body: { jsonrpc: "2.0", method: "notifications/initialized" },
    });
    expect(response.status).toBe(202);
    expect(response.body).toBe("");
  });

  it("answers an unknown method with a JSON-RPC error", async () => {
    const { rpc } = await setup();
    const response = JSON.parse((await rpc("server/discover")).body);
    expect(response.error.code).toBe(-32601);
    expect(response.error.message).toBe("Method not found: server/discover");
  });

  it("runs a tool call and returns its result over an event stream", async () => {
    const onToolCall = vi.fn(async (call: McpToolCall) => ({ content: `ran ${JSON.stringify(call.input)}` }));
    const { rpc } = await setup(onToolCall);

    const response = await rpc("tools/call", {
      name: "run_query",
      arguments: { query: "select 1" },
      _meta: { "claudecode/toolUseId": "toolu_9", progressToken: 4 },
    });

    expect(response.headers["content-type"]).toBe("text/event-stream");
    expect(sseMessages(response.body)).toEqual([
      {
        jsonrpc: "2.0",
        id: 1,
        result: { content: [{ type: "text", text: 'ran {"query":"select 1"}' }], isError: false },
      },
    ]);
    expect(onToolCall.mock.calls[0][0]).toMatchObject({
      toolCallId: "toolu_9",
      name: "run_query",
      input: { query: "select 1" },
    });
  });

  it("makes up an id for a tool call that comes without one", async () => {
    const onToolCall = vi.fn(async (_call: McpToolCall) => ({ content: "ok" }));
    const { rpc } = await setup(onToolCall);
    await rpc("tools/call", { name: "run_query", arguments: {} });
    expect(onToolCall.mock.calls[0][0].toolCallId).toMatch(/^call_/);
  });

  it("reports progress while a tool call waits", async () => {
    let finish: (result: AgentToolResult) => void;
    const { rpc } = await setup(
      () => new Promise<AgentToolResult>((resolve) => (finish = resolve)),
      10
    );

    const pending = rpc("tools/call", { name: "run_query", arguments: {}, _meta: { progressToken: "tok" } });
    await new Promise((resolve) => setTimeout(resolve, 80));
    finish({ content: "The user declined.", isError: true });

    const messages = sseMessages((await pending).body);
    const progress = messages.filter((m) => m.method === "notifications/progress");
    expect(progress.length).toBeGreaterThanOrEqual(2);
    expect(progress[0].params).toEqual({ progressToken: "tok", progress: 1 });
    expect(messages.at(-1).result).toEqual({
      content: [{ type: "text", text: "The user declined." }],
      isError: true,
    });
  });

  it("turns a thrown error into an error result", async () => {
    const { rpc } = await setup(async () => {
      throw new Error("no connection");
    });
    const messages = sseMessages((await rpc("tools/call", { name: "run_query", arguments: {} })).body);
    expect(messages[0].result).toEqual({ content: [{ type: "text", text: "no connection" }], isError: true });
  });

  it("refuses a tool it was not given", async () => {
    const onToolCall = vi.fn(async () => ({ content: "ok" }));
    const { rpc } = await setup(onToolCall);
    const response = JSON.parse((await rpc("tools/call", { name: "drop_everything", arguments: {} })).body);
    expect(response.error.code).toBe(-32602);
    expect(onToolCall).not.toHaveBeenCalled();
  });

  it("aborts the tool call when the agent stops waiting", async () => {
    let call: McpToolCall;
    const { endpoint } = await setup((c) => {
      call = c;
      return new Promise<AgentToolResult>(() => {});
    });

    const req = http.request(endpoint.url, {
      method: "POST",
      headers: { Authorization: `Bearer ${endpoint.token}` },
    });
    req.on("error", () => {});
    req.end(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "run_query", arguments: {} } }));

    await vi.waitFor(() => expect(call).toBeDefined());
    expect(call.signal.aborted).toBe(false);
    req.destroy();
    await vi.waitFor(() => expect(call.signal.aborted).toBe(true));
  });

  describe("access", () => {
    let endpoint: McpEndpoint;
    const body = { jsonrpc: "2.0", id: 1, method: "tools/list" };

    async function attempt(options: { url?: string; headers?: Record<string, string>; method?: string }) {
      ({ endpoint } = await setup());
      return await request(options.url ?? endpoint.url, {
        method: options.method,
        headers: { Authorization: `Bearer ${endpoint.token}`, ...options.headers },
        body: options.method === "GET" ? undefined : body,
      });
    }

    it("refuses a request without the token", async () => {
      expect((await attempt({ headers: { Authorization: "" } })).status).toBe(401);
    });

    it("refuses a request with a wrong token", async () => {
      expect((await attempt({ headers: { Authorization: "Bearer nope" } })).status).toBe(401);
    });

    it("refuses an unknown endpoint the same way", async () => {
      ({ endpoint } = await setup());
      const response = await request(endpoint.url.replace("session-1", "session-2"), {
        headers: { Authorization: `Bearer ${endpoint.token}` },
        body,
      });
      expect(response.status).toBe(401);
    });

    it("refuses a request from a web page", async () => {
      expect((await attempt({ headers: { Origin: "https://example.com" } })).status).toBe(403);
    });

    it("refuses a request sent to another host name", async () => {
      expect((await attempt({ headers: { Host: "evil.example.com" } })).status).toBe(403);
    });

    it("only takes POST", async () => {
      const response = await attempt({ method: "GET" });
      expect(response.status).toBe(405);
      expect(response.headers.allow).toBe("POST");
    });

    it("stops answering once the endpoint is closed", async () => {
      ({ endpoint } = await setup());
      const second = await server.register("session-2", {
        serverName: "beekeeper",
        tools,
        onToolCall: async () => ({ content: "ok" }),
      });
      endpoint.close();
      const response = await request(endpoint.url, {
        headers: { Authorization: `Bearer ${endpoint.token}` },
        body,
      });
      expect(response.status).toBe(401);
      second.close();
    });
  });

  it("refuses a body that is not JSON-RPC", async () => {
    const { endpoint } = await setup();
    const headers = { Authorization: `Bearer ${endpoint.token}` };
    expect((await request(endpoint.url, { headers, body: "not json" })).status).toBe(400);
    expect((await request(endpoint.url, { headers, body: [{ jsonrpc: "2.0", id: 1, method: "ping" }] })).status).toBe(400);
  });
});
