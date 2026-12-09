import {
  describe,
  it,
  expect,
  beforeAll,
  beforeEach,
  afterAll,
  afterEach,
  vi,
} from "vitest";
import os from "os";
import path from "path";
import { SqliteClient } from "@/lib/db/clients/sqlite";
import { CliServer } from "@/services/cliServer/CliServer";
import { RendererMethods } from "@/lib/utility/RendererMethods";
import { newState, state } from "@/handlers/handlerState";
import { getDialectData } from "@shared/lib/dialects";
import {
  Access,
  ActionAnswer,
  CliError,
  Client as BksClient,
} from "@beekeeperstudio/rpc";
import {
  SocketServerPort,
  RpcServer,
  RpcClient,
} from "@beekeeperstudio/rpc/internal";
import { Client as McpClient } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { createMcpServer, CreateMcpServerOptions } from "@/cli/mcp/server";
import { McpSession } from "@/cli/mcp/session";

const socketPath =
  process.platform === "win32"
    ? `\\\\.\\pipe\\bks-mcp-it-${process.pid}`
    : path.join(os.tmpdir(), `bks-mcp-it-${process.pid}.sock`);

const READ_ACCESS: Access = {
  entitiesRead: "allow",
  columnsRead: "allow",
  relationsRead: "allow",
  listingQueriesRun: "allow",
  informationQueriesRun: "always-ask",
  modificationQueriesRun: "deny",
  anonBlockQueriesRun: "deny",
  unknownQueriesRun: "deny",
  openTabs: "allow",
  savedQueriesRead: "deny",
  savedQueriesWrite: "deny",
};

interface ToolResult {
  isError?: boolean;
  content: { type: string; text?: string }[];
}

function text(result: unknown): string {
  return (result as ToolResult).content.map((c) => c.text ?? "").join("\n");
}

describe("bks mcp", () => {
  const channel = new MessageChannel();
  const rendererServer = new RpcServer<RendererMethods>(channel.port1);
  const rendererClient = new RpcClient<RendererMethods>(channel.port2);

  let sqlite: SqliteClient;
  let socket: SocketServerPort;
  let closers: (() => Promise<void>)[] = [];

  async function connect(
    options: {
      approvalWaitMs?: number;
      /** Which protocol revision the client speaks. 2025 clients send their name once, in initialize. */
      era?: "2026-07-28" | "2025";
      socket?: string;
    } & Partial<CreateMcpServerOptions> = {},
  ) {
    const session = new McpSession({
      client: new BksClient({ socketPath: options.socket ?? socketPath }),
      approvalWaitMs: options.approvalWaitMs ?? 5_000,
    });
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    const handle = serveStdio(
      () => createMcpServer(session, { version: "1.2.3", ...options }),
      { transport: serverTransport },
    );
    const mcp = new McpClient(
      { name: "test-agent", title: "Test Agent", version: "1.0.0" },
      options.era === "2025"
        ? {}
        : { versionNegotiation: { mode: { pin: "2026-07-28" } } },
    );
    await mcp.connect(clientTransport);
    closers.push(async () => {
      await mcp.close();
      await session.dispose();
      await handle.close();
    });
    const call = (name: string, args: Record<string, unknown> = {}) =>
      mcp.callTool({ name, arguments: args });
    return { mcp, session, call };
  }

  beforeAll(async () => {
    socket = new SocketServerPort({ socketPath });
    await socket.start();
    new CliServer({
      bksConfig: { cliSystem: { disabled: false } },
      port: socket,
    }).initialize();
    rendererServer.initialize();

    sqlite = new SqliteClient(
      { config: { client: "sqlite", readOnlyMode: false }, db: {} } as any,
      { database: ":memory:", connected: false, connecting: false } as any,
    );
    await sqlite.connect();
    for (const sql of [
      "create table users (id integer primary key, email text not null, name text)",
      "create table orders (id integer primary key, user_id integer not null references users(id), total real)",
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
    state("mcp-state").rendererClient = rendererClient;
  });

  afterAll(async () => {
    await socket?.stop();
    await sqlite?.disconnect();
  });

  beforeEach(() => {
    rendererServer.unregisterAll();
    state("mcp-state").approvedCliClients = [];
  });

  afterEach(async () => {
    for (const close of closers) {
      await close();
    }
    closers = [];
    vi.restoreAllMocks();
  });

  it("lists the tools with hints about what they change", async () => {
    const { mcp } = await connect();
    const { tools } = await mcp.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      "create_saved_query",
      "describe_table",
      "get_saved_query",
      "list_connections",
      "list_entities",
      "list_saved_queries",
      "list_schemas",
      "open_query_tab",
      "request_access",
      "run_query",
      "switch_tab",
      "update_saved_query",
    ]);
    const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
    expect(byName.run_query.annotations?.destructiveHint).toBe(true);
    expect(byName.list_entities.annotations?.readOnlyHint).toBe(true);
    expect(byName.run_query.inputSchema.required).toEqual(["sql"]);
  });

  it("lists the open connections without asking for approval", async () => {
    const requestAccess = vi.fn(async () => READ_ACCESS);
    rendererServer.register("cli/requestAccess", requestAccess);
    const { call } = await connect();
    const result = await call("list_connections");
    expect(result.isError).toBeFalsy();
    expect(text(result)).toContain("Local Dev");
    expect(text(result)).toContain("not requested");
    expect(requestAccess).not.toHaveBeenCalled();
  });

  it.each(["2026-07-28", "2025"] as const)(
    "asks for approval on the first call, named after the MCP client (%s client)",
    async (era) => {
      const requestAccess = vi.fn(async () => READ_ACCESS);
      rendererServer.register("cli/requestAccess", requestAccess);
      const { call } = await connect({ era });

      const tables = await call("list_entities", { types: ["table"] });
      expect(tables.isError).toBeFalsy();
      expect(text(tables)).toContain("users");
      expect(text(tables)).toContain("orders");
      expect(text(tables)).not.toContain("recent_users");
      expect(requestAccess).toHaveBeenCalledTimes(1);
      expect(requestAccess.mock.calls[0][0]).toMatchObject({
        clientName: "Test Agent",
        connectionName: "Local Dev",
      });

      // the token is kept for later calls
      await call("list_schemas");
      expect(requestAccess).toHaveBeenCalledTimes(1);
      expect(text(await call("list_connections"))).toContain("approved");
    },
  );

  it("returns while the user hasn't answered, and keeps the request open", async () => {
    const answer = Promise.withResolvers<Access>();
    const requestAccess = vi.fn(() => answer.promise);
    rendererServer.register("cli/requestAccess", requestAccess);
    const { call } = await connect({ approvalWaitMs: 50 });

    const pending = await call("list_schemas");
    expect(pending.isError).toBe(true);
    expect(text(pending)).toContain("APPROVAL_PENDING");
    expect(text(pending)).toContain("Beekeeper Studio");
    expect(text(await call("list_connections"))).toContain(
      "waiting for the user",
    );

    // asking again waits for the same request
    expect((await call("list_schemas")).isError).toBe(true);
    expect(requestAccess).toHaveBeenCalledTimes(1);

    answer.resolve(READ_ACCESS);
    await vi.waitFor(async () => {
      expect(text(await call("list_connections"))).toContain("| approved");
    });
    expect((await call("list_schemas")).isError).toBeFalsy();
    expect(requestAccess).toHaveBeenCalledTimes(1);
  });

  it("keeps the approval request open when the tool call is cancelled", async () => {
    const answer = Promise.withResolvers<Access>();
    const requestAccess = vi.fn(() => answer.promise);
    rendererServer.register("cli/requestAccess", requestAccess);
    const { mcp, call } = await connect();

    const controller = new AbortController();
    const cancelled = mcp.callTool(
      { name: "list_schemas", arguments: {} },
      { signal: controller.signal },
    );
    await vi.waitFor(() => expect(requestAccess).toHaveBeenCalled());
    controller.abort();
    await expect(cancelled).rejects.toThrow();

    answer.resolve(READ_ACCESS);
    expect((await call("list_schemas")).isError).toBeFalsy();
    expect(requestAccess).toHaveBeenCalledTimes(1);
  });

  it("sends progress while it waits, for clients that ask for it", async () => {
    const answer = Promise.withResolvers<Access>();
    rendererServer.register("cli/requestAccess", () => answer.promise);
    const { mcp } = await connect({ progressIntervalMs: 10 });

    const onprogress = vi.fn();
    const result = mcp.callTool(
      { name: "list_schemas", arguments: {} },
      { onprogress },
    );
    await vi.waitFor(() => expect(onprogress).toHaveBeenCalled());
    answer.resolve(READ_ACCESS);
    expect((await result).isError).toBeFalsy();
    expect(onprogress.mock.calls[0][0]).toMatchObject({
      message: "Waiting for Beekeeper Studio",
    });
  });

  it("doesn't ask again on its own once the user denied", async () => {
    const requestAccess = vi.fn(async () => {
      throw new CliError("APPROVAL_DENIED", "Denied.");
    });
    rendererServer.register("cli/requestAccess", requestAccess);
    const { call } = await connect();

    const denied = await call("list_schemas");
    expect(denied.isError).toBe(true);
    expect(text(denied)).toContain("APPROVAL_DENIED");
    expect(text(denied)).toContain('The user denied access to "Local Dev"');

    expect(text(await call("list_schemas"))).toContain("APPROVAL_DENIED");
    expect(text(await call("list_connections"))).toContain("denied by the user");
    expect(requestAccess).toHaveBeenCalledTimes(1);

    // request_access asks again
    requestAccess.mockImplementation(async () => READ_ACCESS);
    const approved = await call("request_access");
    expect(approved.isError).toBeFalsy();
    expect(text(approved)).toContain('Access to "Local Dev" (sqlite) is approved.');
    expect(requestAccess).toHaveBeenCalledTimes(2);
  });

  it("asks again after the user revoked the client in the app", async () => {
    const requestAccess = vi.fn(async () => READ_ACCESS);
    rendererServer.register("cli/requestAccess", requestAccess);
    const { call } = await connect();
    expect((await call("list_schemas")).isError).toBeFalsy();

    state("mcp-state").approvedCliClients = [];
    const ended = await call("list_schemas");
    expect(ended.isError).toBe(true);
    expect(text(ended)).toContain('Access to "Local Dev" has ended');

    expect((await call("list_schemas")).isError).toBeFalsy();
    expect(requestAccess).toHaveBeenCalledTimes(2);
  });

  it("revokes its tokens when it stops", async () => {
    rendererServer.register("cli/requestAccess", async () => READ_ACCESS);
    const { call, session } = await connect();
    await call("list_schemas");
    expect(state("mcp-state").approvedCliClients).toHaveLength(1);

    await session.dispose();
    expect(state("mcp-state").approvedCliClients).toHaveLength(0);
  });

  it("says when Beekeeper Studio is not running", async () => {
    const { call } = await connect({
      socket: path.join(os.tmpdir(), `bks-mcp-missing-${process.pid}.sock`),
    });
    const result = await call("list_connections");
    expect(result.isError).toBe(true);
    expect(text(result)).toContain("Error (NOT_RUNNING)");
    expect(text(result)).toContain("Ask the user to start Beekeeper Studio");
  });

  it("names an unknown connection and lists the open ones", async () => {
    const { call } = await connect();
    const result = await call("list_schemas", { connection: "Production" });
    expect(text(result)).toContain("UNKNOWN_CONNECTION");
    expect(text(result)).toContain("Pass `connection`");
    expect(text(result)).toContain("Local Dev [sqlite]");
  });

  describe("tools", () => {
    let call: Awaited<ReturnType<typeof connect>>["call"];
    let confirm: PromiseWithResolvers<ActionAnswer> | undefined;
    const tabs: unknown[] = [];

    beforeEach(async () => {
      rendererServer.register("cli/requestAccess", async () => READ_ACCESS);
      rendererServer.register("cli/confirmAction", async () => {
        confirm = Promise.withResolvers();
        return await confirm.promise;
      });
      rendererServer.register("cli/openTab", async (params) => {
        tabs.push(params);
        return tabs.length;
      });
      rendererServer.register("cli/switchTab", async ({ tabId }) => {
        if (tabId > tabs.length) {
          throw new CliError("NOT_FOUND", `No open tab with id ${tabId}.`);
        }
      });
      confirm = undefined;
      ({ call } = await connect());
    });

    it("describes a table given as schema.name", async () => {
      const result = await call("describe_table", { name: "main.users" });
      expect(result.isError).toBeFalsy();
      expect(text(result)).toContain("## Columns");
      expect(text(result)).toContain("email");
    });

    it("writes warnings with argument names instead of CLI flags", async () => {
      const result = await call("describe_table", {
        name: "users",
        schema: "nope",
      });
      expect(text(result)).toContain(
        "This connection has no schemas, so `schema` was ignored.",
      );
    });

    it("runs a query", async () => {
      const result = await call("run_query", {
        sql: "select id, email from users order by id",
      });
      expect(result.isError).toBeFalsy();
      expect(text(result)).toContain("a@example.com");
      expect(text(result)).toContain("b@example.com");
      expect(text(result)).not.toContain("Only part of the rows");
    });

    it("returns at most max_rows rows", async () => {
      const result = await call("run_query", {
        sql: "select id from users order by id",
        max_rows: 1,
      });
      expect(text(result)).toContain("first 1 of 2 rows");
      expect(text(result)).toContain("Only part of the rows are shown");
    });

    it("cuts long values", async () => {
      const result = await call("run_query", {
        sql: "select replace(hex(zeroblob(1000)), '0', 'x') as long",
      });
      expect(text(result)).toContain("… (2000 characters)");
      expect(text(result)).toContain("Values longer than 1000 characters are cut.");
    });

    it("rejects a statement type the user didn't allow, with a hint for MCP", async () => {
      const result = await call("run_query", { sql: "delete from users" });
      expect(result.isError).toBe(true);
      expect(text(result)).toContain("NOT_PERMITTED");
      expect(text(result)).toContain("`request_access`");
      expect(text(result)).not.toContain("bks request-access");
    });

    it("waits for the user to confirm, and shows the SQL the user ran instead", async () => {
      const result = call("run_query", { sql: "explain select 1" });
      await vi.waitFor(() => expect(confirm).toBeDefined());
      confirm.resolve({ allowed: true, editedSql: "select 42 as answer" });
      const text_ = text(await result);
      expect(text_).toContain("The user edited the query and ran this instead");
      expect(text_).toContain("42");
    });

    it("fails when the user doesn't confirm", async () => {
      const result = call("run_query", { sql: "explain select 1" });
      await vi.waitFor(() => expect(confirm).toBeDefined());
      confirm.resolve({ allowed: false });
      expect(text(await result)).toContain("ACTION_DENIED");
    });

    it("opens a query tab and switches back to it", async () => {
      const opened = await call("open_query_tab", { sql: "select 1" });
      expect(text(opened)).toBe(`Opened query tab ${tabs.length} in Beekeeper Studio.`);
      expect(tabs.at(-1)).toEqual({ tab: "query", sql: "select 1" });

      const switched = await call("switch_tab", { tab_id: tabs.length });
      expect(switched.isError).toBeFalsy();
      const missing = await call("switch_tab", { tab_id: 999 });
      expect(text(missing)).toContain("No open tab with id 999.");
    });

    it("checks the arguments before calling the app", async () => {
      const result = await call("run_query", {});
      expect(result.isError).toBe(true);
      const update = await call("update_saved_query", { id: 1 });
      expect(text(update)).toContain("Pass a new `title`, new `sql`, or both.");
    });
  });
});
