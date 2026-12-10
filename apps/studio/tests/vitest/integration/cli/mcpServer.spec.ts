import {
  describe,
  it,
  expect,
  beforeAll,
  beforeEach,
  afterAll,
  afterEach,
} from "vitest";
import net from "net";
import os from "os";
import path from "path";
import { SqliteClient } from "@/lib/db/clients/sqlite";
import { CliServer } from "@/services/cliServer/CliServer";
import { CliRendererClient } from "@/services/cliServer/CliRendererClient";
import type {
  CliActivityEnded,
  CliActivityStarted,
} from "@/services/cliServer/auditLog";
import { isMcpRequest } from "@/services/cliServer/mcp/handlers";
import { McpServer } from "@/services/cliServer/mcp/server";
import type { RendererMethods } from "@/lib/utility/RendererMethods";
import { newState, state } from "@/handlers/handlerState";
import { getDialectData } from "@shared/lib/dialects";
import { type Access } from "@beekeeperstudio/rpc";
import { RpcServer, SocketServerPort } from "@beekeeperstudio/rpc/internal";

const socketPath =
  process.platform === "win32"
    ? `\\\\.\\pipe\\bks-mcp-server-it-${process.pid}`
    : path.join(os.tmpdir(), `bks-mcp-server-it-${process.pid}.sock`);

const READ_ACCESS: Access = {
  listSchemas: "allow",
  listTables: "allow",
  listViews: "allow",
  listMaterializedViews: "allow",
  listRoutines: "allow",
  listTableColumns: "allow",
  getTableKeys: "allow",
  listTableIndexes: "allow",
  listTableTriggers: "allow",
  executeQueryListing: "allow",
  executeQueryInformation: "always-ask",
  executeQueryModification: "deny",
  executeQueryAnonBlock: "deny",
  executeQueryUnknown: "deny",
  openTab: "allow",
  switchTab: "allow",
  listSavedQueries: "deny",
  getSavedQuery: "deny",
  createSavedQuery: "deny",
  updateSavedQuery: "deny",
};

interface ToolResult {
  isError?: boolean;
  content: { type: string; text?: string }[];
}

function text(result: unknown): string {
  return (result as ToolResult).content.map((c) => c.text ?? "").join("\n");
}

/** The agent's side of `bks mcp`: one JSON-RPC message per line over the socket. */
class RawMcpClient {
  private socket!: net.Socket;
  private buffer = "";
  private nextId = 0;
  private readonly pending = new Map<
    number,
    { resolve: (value: any) => void; reject: (error: any) => void }
  >();

  async connect(): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      this.socket = net.createConnection(socketPath);
      this.socket.setEncoding("utf8");
      this.socket.once("error", reject);
      this.socket.once("connect", () => {
        this.socket.off("error", reject);
        resolve();
      });
      this.socket.on("data", (chunk: string) => this.onData(chunk));
    });
  }

  private onData(chunk: string): void {
    this.buffer += chunk;
    let newline = this.buffer.indexOf("\n");
    while (newline !== -1) {
      const line = this.buffer.slice(0, newline);
      this.buffer = this.buffer.slice(newline + 1);
      if (line.trim()) {
        const message = JSON.parse(line);
        const pending = this.pending.get(message.id);
        if (pending) {
          this.pending.delete(message.id);
          if (message.error) {
            pending.reject(message.error);
          } else {
            pending.resolve(message.result);
          }
        }
      }
      newline = this.buffer.indexOf("\n");
    }
  }

  request(method: string, params?: unknown): Promise<any> {
    const id = this.nextId++;
    const promise = new Promise<any>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
    });
    this.socket.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    return promise;
  }

  notify(method: string, params?: unknown): void {
    this.socket.write(JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n");
  }

  /** initialize + notifications/initialized, as a client does on connect. */
  async handshake(clientName = "test-agent"): Promise<any> {
    const result = await this.request("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: clientName, version: "1.0.0" },
    });
    this.notify("notifications/initialized");
    return result;
  }

  call(name: string, args: Record<string, unknown> = {}): Promise<ToolResult> {
    return this.request("tools/call", { name, arguments: args });
  }

  async close(): Promise<void> {
    if (this.socket.destroyed) {
      return;
    }
    await new Promise<void>((resolve) => {
      this.socket.once("close", () => resolve());
      this.socket.end();
    });
  }
}

describe("MCP served by CliServer", () => {
  const channel = new MessageChannel();
  const rendererServer = new RpcServer<RendererMethods>(channel.port1);
  const bksConfig = { cliSystem: { disabled: false } };
  const auditLog: (CliActivityStarted | CliActivityEnded)[] = [];

  let sqlite: SqliteClient;
  let socket: SocketServerPort;
  let cliServer: CliServer;
  const clients: RawMcpClient[] = [];

  function loggedMethods(): string[] {
    return auditLog
      .filter((entry) => entry.event === "started")
      .map((entry) => entry.method);
  }

  async function connect(): Promise<RawMcpClient> {
    const client = new RawMcpClient();
    await client.connect();
    clients.push(client);
    return client;
  }

  beforeAll(async () => {
    socket = new SocketServerPort({ socketPath });
    await socket.start();
    cliServer = new CliServer({
      bksConfig,
      port: socket,
      log: {
        info: (entry: CliActivityStarted | CliActivityEnded) =>
          auditLog.push(entry),
      } as any,
    });
    cliServer.initialize();
    const mcpServer = new McpServer({
      runner: cliServer,
      appVersion: "1.2.3",
      approvalWaitMs: 2_000,
    });
    socket.onStream(isMcpRequest, mcpServer.handleConnection);
    rendererServer.initialize();

    sqlite = new SqliteClient(
      { config: { client: "sqlite", readOnlyMode: false }, db: {} } as any,
      { database: ":memory:", connected: false, connecting: false } as any,
    );
    await sqlite.connect();
    for (const sql of [
      "create table users (id integer primary key, email text not null, name text)",
      "create view recent_users as select id, email from users",
      "insert into users (id, email, name) values (1, 'a@example.com', 'Ann'), (2, 'b@example.com', 'Bob')",
    ]) {
      await sqlite.executeQuery(sql);
    }

    newState("mcp-state");
    state("mcp-state").connection = sqlite;
    state("mcp-state").usedConfig = {
      id: 1,
      name: "Local Dev",
      connectionType: "sqlite",
      readOnlyMode: false,
    } as any;
    state("mcp-state").database = ":memory:";
    state("mcp-state").dialectData = getDialectData("sqlite");
    state("mcp-state").rendererClient = new CliRendererClient(
      channel.port2,
      state("mcp-state"),
    );
  });

  afterAll(async () => {
    await socket?.stop();
    await sqlite?.disconnect();
    channel.port1.close();
    channel.port2.close();
  });

  beforeEach(() => {
    rendererServer.unregisterAll();
    state("mcp-state").cliClients = [];
    bksConfig.cliSystem.disabled = false;
    auditLog.length = 0;
  });

  afterEach(async () => {
    for (const client of clients.splice(0)) {
      await client.close().catch(() => {});
    }
  });

  function approveWith(access: Access): void {
    rendererServer.onRequest("cli/requestAccess", (() => access) as any);
  }

  it("answers the initialize handshake", async () => {
    const client = await connect();
    const result = await client.handshake();
    expect(result.protocolVersion).toBe("2025-06-18");
    expect(result.serverInfo).toEqual({
      name: "beekeeper-studio",
      title: "Beekeeper Studio",
      version: "1.2.3",
    });
    expect(result.capabilities.tools).toBeDefined();
  });

  it("falls back to the newest revision it speaks for an unknown one", async () => {
    const client = await connect();
    const result = await client.request("initialize", {
      protocolVersion: "1999-01-01",
      capabilities: {},
      clientInfo: { name: "x", version: "1" },
    });
    expect(result.protocolVersion).toBe("2025-11-25");
  });

  it("answers ping", async () => {
    const client = await connect();
    await client.handshake();
    expect(await client.request("ping")).toEqual({});
  });

  it("has a tool for each method a client can be approved for", async () => {
    const client = await connect();
    await client.handshake();
    const { tools } = await client.request("tools/list");
    const names = tools.map((t: any) => t.name);
    expect(names).toContain("list_open_connections");
    expect(names).toContain("execute_query");
    expect(names).toContain("request_access");
    expect(tools.length).toBe(18);
  });

  it("lists the open connections without asking for approval", async () => {
    const client = await connect();
    await client.handshake();
    const result = await client.call("list_open_connections");
    expect(result.isError).toBeFalsy();
    expect(text(result)).toContain("Local Dev");
    // No approval was needed, so nothing was logged for the handshake either.
    expect(loggedMethods()).toEqual(["listOpenConnections"]);
  });

  it("runs a query once the user approves, and records the call in the audit log", async () => {
    approveWith(READ_ACCESS);
    const client = await connect();
    await client.handshake();
    const result = await client.call("execute_query", {
      sql: "select * from users order by id",
    });
    expect(result.isError).toBeFalsy();
    expect(text(result)).toContain("a@example.com");
    // The handshake and tools/call are not audited; the CLI calls are.
    expect(loggedMethods()).toContain("executeQuery");
    expect(loggedMethods()).not.toContain("tools/call");
    expect(loggedMethods()).not.toContain("initialize");
  });

  it("reports APPROVAL_DENIED when the user denies access", async () => {
    rendererServer.onRequest("cli/requestAccess", (() => false) as any);
    const client = await connect();
    await client.handshake();
    const result = await client.call("list_schemas");
    expect(result.isError).toBe(true);
    expect(text(result)).toContain("APPROVAL_DENIED");
  });

  it("refuses every tool while the CLI is switched off", async () => {
    bksConfig.cliSystem.disabled = true;
    const client = await connect();
    await client.handshake();
    const result = await client.call("list_open_connections");
    expect(result.isError).toBe(true);
    expect(text(result)).toContain("CLI_DISABLED");
  });

  it("revokes a connection's token when its socket closes", async () => {
    approveWith(READ_ACCESS);
    const client = await connect();
    await client.handshake();
    await client.call("list_schemas");
    expect(state("mcp-state").cliClients.length).toBe(1);
    await client.close();
    // The port reports the connection closed; the session is disposed and the token revoked.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(state("mcp-state").cliClients.length).toBe(0);
  });

  it("keeps two connections' sessions apart despite their reused request ids", async () => {
    approveWith(READ_ACCESS);
    const a = await connect();
    const b = await connect();
    // Both number their requests from 0, so their ids collide on the wire.
    await Promise.all([a.handshake("agent-a"), b.handshake("agent-b")]);
    const [ra, rb] = await Promise.all([
      a.call("list_open_connections"),
      b.call("list_open_connections"),
    ]);
    expect(text(ra)).toContain("Local Dev");
    expect(text(rb)).toContain("Local Dev");
  });

  it("checks a tool's arguments before asking the app", async () => {
    const client = await connect();
    await client.handshake();
    const result = await client.call("get_saved_query", {});
    expect(result.isError).toBe(true);
    expect(text(result)).toContain("`id` is required");
    // Nothing reached the app, so nothing was approved or logged.
    expect(loggedMethods()).toEqual([]);
  });
});
