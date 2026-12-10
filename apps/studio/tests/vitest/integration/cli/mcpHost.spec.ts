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
import { PassThrough, type Readable, type Writable } from "stream";
import { SqliteClient } from "@/lib/db/clients/sqlite";
import { CliServer } from "@/services/cliServer/CliServer";
import { CliRendererClient } from "@/services/cliServer/CliRendererClient";
import type {
  CliActivityEnded,
  CliActivityStarted,
} from "@/services/cliServer/auditLog";
import {
  McpHost,
  isMcpRequest,
  type McpHostOptions,
} from "@/services/cliServer/mcp/McpHost";
import type { RendererMethods } from "@/lib/utility/RendererMethods";
import { newState, state } from "@/handlers/handlerState";
import { getDialectData } from "@shared/lib/dialects";
import { pipeMcp } from "@/cli/mcp";
import {
  CliError,
  type Access,
  type ActionAnswer,
  type ApprovalRequester,
  type RequestContext,
} from "@beekeeperstudio/rpc";
import { RpcServer, SocketServerPort } from "@beekeeperstudio/rpc/internal";
import {
  Client as McpClient,
  ReadBuffer,
  serializeMessage,
  type JSONRPCMessage,
  type Transport,
} from "@modelcontextprotocol/client";

const socketPath =
  process.platform === "win32"
    ? `\\\\.\\pipe\\bks-mcp-host-it-${process.pid}`
    : path.join(os.tmpdir(), `bks-mcp-host-it-${process.pid}.sock`);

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

/** The agent's side of `bks mcp`: one JSON-RPC message per line on its stdin and stdout. */
class AgentTransport implements Transport {
  onmessage?: (message: JSONRPCMessage) => void;
  onclose?: () => void;
  onerror?: (error: Error) => void;
  private readonly buffer = new ReadBuffer();
  private closed = false;

  constructor(
    private readonly toBks: Writable,
    private readonly fromBks: Readable,
  ) {}

  async start(): Promise<void> {
    this.fromBks.on("data", (chunk: Buffer) => {
      this.buffer.append(chunk);
      let message: JSONRPCMessage | null;
      while ((message = this.buffer.readMessage()) !== null) {
        this.onmessage?.(message);
      }
    });
    this.fromBks.once("end", () => this.finish());
  }

  async send(message: JSONRPCMessage): Promise<void> {
    this.toBks.write(serializeMessage(message));
  }

  async close(): Promise<void> {
    this.toBks.end();
    this.finish();
  }

  private finish(): void {
    if (!this.closed) {
      this.closed = true;
      this.onclose?.();
    }
  }
}

describe("MCP in the app", () => {
  const channel = new MessageChannel();
  const rendererServer = new RpcServer<RendererMethods>(channel.port1);
  const bksConfig = { cliSystem: { disabled: false } };

  /** What CliServer writes to cli.log. */
  const auditLog: (CliActivityStarted | CliActivityEnded)[] = [];

  let sqlite: SqliteClient;
  let socket: SocketServerPort;
  let cliServer: CliServer;
  const closers: (() => Promise<void>)[] = [];

  function loggedCalls(): string[] {
    return auditLog
      .filter((entry) => entry.event === "started")
      .map((entry) => entry.method);
  }

  /** Starts an agent that reaches the app through `bks mcp`, as an MCP client launches it. */
  async function connect(
    options: {
      /** Which protocol revision the agent speaks. 2025 clients send their name once, in initialize. */
      era?: "2026-07-28" | "2025";
    } & Partial<Omit<McpHostOptions, "runner">> = {},
  ) {
    const host = new McpHost({
      runner: cliServer,
      version: "1.2.3",
      approvalWaitMs: 5_000,
      ...options,
    });
    socket.onStream(isMcpRequest, host.serve);

    const stdin = new PassThrough();
    const stdout = new PassThrough();
    const bks = pipeMcp({ socketPath, stdin, stdout });
    const mcp = new McpClient(
      { name: "test-agent", title: "Test Agent", version: "1.0.0" },
      options.era === "2025"
        ? {}
        : { versionNegotiation: { mode: { pin: "2026-07-28" } } },
    );
    await mcp.connect(new AgentTransport(stdin, stdout));
    const disconnect = async () => {
      await mcp.close();
      return await bks;
    };
    closers.push(async () => {
      await disconnect();
    });
    const call = (name: string, args: Record<string, unknown> = {}) =>
      mcp.callTool({ name, arguments: args });
    return { mcp, call, disconnect };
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
    for (const close of closers.splice(0)) {
      await close();
    }
    vi.restoreAllMocks();
  });

  it("has a tool for each method a client can be approved for", async () => {
    const { mcp } = await connect();
    const { tools } = await mcp.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      "create_saved_query",
      "execute_query",
      "get_saved_query",
      "get_table_keys",
      "list_materialized_views",
      "list_open_connections",
      "list_routines",
      "list_saved_queries",
      "list_schemas",
      "list_table_columns",
      "list_table_indexes",
      "list_table_triggers",
      "list_tables",
      "list_views",
      "open_tab",
      "request_access",
      "switch_tab",
      "update_saved_query",
    ]);
    const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
    expect(byName.execute_query.annotations?.destructiveHint).toBe(true);
    expect(byName.list_tables.annotations?.readOnlyHint).toBe(true);
    expect(byName.execute_query.inputSchema.required).toEqual(["sql"]);
  });

  it("lists the open connections without asking for approval", async () => {
    const requestAccess = vi.fn(async () => READ_ACCESS);
    rendererServer.onRequest("cli/requestAccess", requestAccess);
    const { call } = await connect();
    const result = await call("list_open_connections");
    expect(result.isError).toBeFalsy();
    expect(text(result)).toContain("Local Dev");
    expect(text(result)).toContain("not requested");
    expect(requestAccess).not.toHaveBeenCalled();
  });

  it.each(["2026-07-28", "2025"] as const)(
    "asks for approval on the first call, named after the MCP client (%s client)",
    async (era) => {
      const requestAccess = vi.fn(
        async (_requester: ApprovalRequester) => READ_ACCESS,
      );
      rendererServer.onRequest("cli/requestAccess", requestAccess);
      const { call } = await connect({ era });

      const tables = await call("list_tables");
      expect(tables.isError).toBeFalsy();
      expect(text(tables)).toContain("users");
      expect(text(tables)).toContain("orders");
      expect(text(tables)).not.toContain("recent_users");
      expect(requestAccess).toHaveBeenCalledTimes(1);
      expect(requestAccess.mock.calls[0][0]).toMatchObject({
        clientName: "Test Agent",
        connectionName: "Local Dev",
      });
      expect(state("mcp-state").cliClients).toHaveLength(1);
      expect(state("mcp-state").cliClients[0].name).toBe("Test Agent");

      // the approval is kept for later calls
      await call("list_schemas");
      expect(requestAccess).toHaveBeenCalledTimes(1);
      expect(text(await call("list_open_connections"))).toContain("approved");
    },
  );

  it("records its calls in the audit log and the activity tab, as bks commands", async () => {
    rendererServer.onRequest("cli/requestAccess", async () => READ_ACCESS);
    const activity: CliActivityStarted[] = [];
    rendererServer.onNotification(
      "cli/activityStarted",
      (entry: CliActivityStarted) => activity.push(entry),
    );
    const { call } = await connect();

    await call("execute_query", { sql: "select 1 as one" });
    await call("list_tables");
    // The connections are listed to find the one to ask for, and not again once it is approved.
    expect(loggedCalls()).toEqual([
      "listOpenConnections",
      "requestAccess",
      "executeQuery",
      "listTables",
    ]);
    const entry = auditLog.find((e) => e.method === "executeQuery");
    expect(entry).toMatchObject({
      clientName: "Test Agent",
      params: { sql: "select 1 as one" },
    });
    expect(JSON.stringify(auditLog)).not.toContain("bks_");
    await vi.waitFor(() =>
      expect(activity.map((e) => e.method)).toEqual([
        "executeQuery",
        "listTables",
      ]),
    );

    await call("list_open_connections");
    expect(loggedCalls().at(-1)).toBe("listOpenConnections");
  });

  it("returns while the user hasn't answered, and keeps the request open", async () => {
    const answer = Promise.withResolvers<Access>();
    const requestAccess = vi.fn(() => answer.promise);
    rendererServer.onRequest("cli/requestAccess", requestAccess);
    const { call } = await connect({ approvalWaitMs: 50 });

    const pending = await call("list_schemas");
    expect(pending.isError).toBe(true);
    expect(text(pending)).toContain("APPROVAL_PENDING");
    expect(text(pending)).toContain("Beekeeper Studio");
    expect(text(await call("list_open_connections"))).toContain(
      "waiting for the user",
    );

    // asking again waits for the same request
    expect((await call("list_schemas")).isError).toBe(true);
    expect(requestAccess).toHaveBeenCalledTimes(1);

    answer.resolve(READ_ACCESS);
    await vi.waitFor(async () => {
      expect(text(await call("list_open_connections"))).toContain("| approved");
    });
    expect((await call("list_schemas")).isError).toBeFalsy();
    expect(requestAccess).toHaveBeenCalledTimes(1);
  });

  it("keeps the approval request open when the tool call is cancelled", async () => {
    const answer = Promise.withResolvers<Access>();
    const requestAccess = vi.fn(() => answer.promise);
    rendererServer.onRequest("cli/requestAccess", requestAccess);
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
    rendererServer.onRequest("cli/requestAccess", () => answer.promise);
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
    const requestAccess = vi.fn(async (): Promise<Access> => {
      throw new CliError("APPROVAL_DENIED", "Denied.");
    });
    rendererServer.onRequest("cli/requestAccess", requestAccess);
    const { call } = await connect();

    const denied = await call("list_schemas");
    expect(denied.isError).toBe(true);
    expect(text(denied)).toContain("APPROVAL_DENIED");
    expect(text(denied)).toContain('The user denied access to "Local Dev"');

    expect(text(await call("list_schemas"))).toContain("APPROVAL_DENIED");
    expect(text(await call("list_open_connections"))).toContain(
      "denied by the user",
    );
    expect(requestAccess).toHaveBeenCalledTimes(1);

    // request_access asks again
    requestAccess.mockImplementation(async () => READ_ACCESS);
    const approved = await call("request_access");
    expect(approved.isError).toBeFalsy();
    expect(text(approved)).toContain(
      'Access to "Local Dev" (sqlite) is approved.',
    );
    expect(requestAccess).toHaveBeenCalledTimes(2);
  });

  it("stops once the user revokes it in the app, until request_access asks again", async () => {
    const requestAccess = vi.fn(async () => READ_ACCESS);
    rendererServer.onRequest("cli/requestAccess", requestAccess);
    const { call } = await connect();
    expect((await call("list_schemas")).isError).toBeFalsy();

    cliServer.revokeClient(state("mcp-state").cliClients[0].token);
    const ended = await call("list_schemas");
    expect(ended.isError).toBe(true);
    expect(text(ended)).toContain('Access to "Local Dev" has ended.');
    expect(text(ended)).toContain("Call `request_access` to ask again");
    expect(text(await call("list_open_connections"))).toContain("| ended");
    expect((await call("list_schemas")).isError).toBe(true);
    expect(requestAccess).toHaveBeenCalledTimes(1);

    expect((await call("request_access")).isError).toBeFalsy();
    expect((await call("list_schemas")).isError).toBeFalsy();
    expect(requestAccess).toHaveBeenCalledTimes(2);
  });

  it("doesn't ask again when request_access is called while approved", async () => {
    const requestAccess = vi.fn(async () => READ_ACCESS);
    rendererServer.onRequest("cli/requestAccess", requestAccess);
    const { call } = await connect();
    expect((await call("request_access")).isError).toBeFalsy();
    expect((await call("request_access")).isError).toBeFalsy();
    expect(requestAccess).toHaveBeenCalledTimes(1);
  });

  it("revokes its approval when the agent disconnects", async () => {
    rendererServer.onRequest("cli/requestAccess", async () => READ_ACCESS);
    const { call, disconnect } = await connect();
    await call("list_schemas");
    expect(state("mcp-state").cliClients).toHaveLength(1);

    await expect(disconnect()).resolves.toBe("client");
    await vi.waitFor(() =>
      expect(state("mcp-state").cliClients).toHaveLength(0),
    );
  });

  it("closes the approval request when the agent disconnects", async () => {
    const asked = Promise.withResolvers<AbortSignal>();
    rendererServer.onRequest(
      "cli/requestAccess",
      (_params, context: RequestContext) => {
        asked.resolve(context.signal);
        return new Promise<Access>(() => {});
      },
    );
    const { mcp, disconnect } = await connect();
    mcp.callTool({ name: "list_schemas", arguments: {} }).catch(() => {});
    const signal = await asked.promise;

    await disconnect();
    await vi.waitFor(() => expect(signal.aborted).toBe(true));
    expect(state("mcp-state").cliClients).toHaveLength(0);
  });

  it("names an unknown connection and lists the open ones", async () => {
    const { call } = await connect();
    const result = await call("list_schemas", { connection: "Production" });
    expect(text(result)).toContain("UNKNOWN_CONNECTION");
    expect(text(result)).toContain("Pass `connection`");
    expect(text(result)).toContain("Local Dev [sqlite]");
  });

  it("refuses every call while the CLI is switched off", async () => {
    rendererServer.onRequest("cli/requestAccess", async () => READ_ACCESS);
    const { call } = await connect();
    expect((await call("list_schemas")).isError).toBeFalsy();

    bksConfig.cliSystem.disabled = true;
    for (const [tool, args] of [
      ["list_open_connections", {}],
      ["list_schemas", {}],
      ["list_schemas", { connection: "Production" }],
    ] as const) {
      const result = await call(tool, args);
      expect(result.isError).toBe(true);
      expect(text(result)).toContain("CLI_DISABLED");
      expect(text(result)).toContain("Turn on Enable CLI");
      expect(text(result)).not.toContain("Local Dev");
    }
  });

  describe("tools", () => {
    let call: Awaited<ReturnType<typeof connect>>["call"];
    let confirm: PromiseWithResolvers<ActionAnswer> | undefined;
    let tabs: unknown[];

    beforeEach(async () => {
      tabs = [];
      confirm = undefined;
      rendererServer.onRequest("cli/requestAccess", async () => READ_ACCESS);
      rendererServer.onRequest("cli/confirmAction", async () => {
        confirm = Promise.withResolvers();
        return await confirm.promise;
      });
      rendererServer.onRequest("coreTabs/openTab", async (params) => {
        tabs.push(params);
        return tabs.length;
      });
      rendererServer.onRequest("coreTabs/switchTab", async ({ tabId }) => {
        if (tabId > tabs.length) {
          throw new CliError("NOT_FOUND", `No open tab with id ${tabId}.`);
        }
      });
      ({ call } = await connect());
    });

    it("lists tables and views", async () => {
      expect(text(await call("list_tables"))).toContain("orders");
      expect(text(await call("list_views"))).toContain("recent_users");
    });

    it("lists the columns of a table given as schema.name", async () => {
      const result = await call("list_table_columns", { name: "main.users" });
      expect(result.isError).toBeFalsy();
      // SQLite reports no schema for its tables.
      expect(text(result)).toContain("# users (table)");
      expect(text(result)).toContain("email");
    });

    it("gets the keys of a table", async () => {
      const result = await call("get_table_keys", { name: "orders" });
      expect(result.isError).toBeFalsy();
      expect(text(result)).toContain("## Foreign keys");
      expect(text(result)).toContain("user_id");
    });

    it("names the tool to call in a hint written for bks", async () => {
      const result = await call("list_table_columns", { name: "nope" });
      expect(text(result)).toContain("NOT_FOUND");
      expect(text(result)).toContain("Call `list_tables` or `list_views`");
      expect(text(result)).not.toContain("bks ");
    });

    it("executes a query", async () => {
      const result = await call("execute_query", {
        sql: "select id, email from users order by id",
      });
      expect(result.isError).toBeFalsy();
      expect(text(result)).toContain("a@example.com");
      expect(text(result)).toContain("b@example.com");
      expect(text(result)).not.toContain("Only part of the rows");
    });

    it("returns at most max_rows rows", async () => {
      const result = await call("execute_query", {
        sql: "select id from users order by id",
        max_rows: 1,
      });
      expect(text(result)).toContain("first 1 of 2 rows");
      expect(text(result)).toContain("Only part of the rows are shown");
    });

    it("cuts long values", async () => {
      const result = await call("execute_query", {
        sql: "select replace(hex(zeroblob(1000)), '0', 'x') as long",
      });
      expect(text(result)).toContain("… (2000 characters)");
      expect(text(result)).toContain(
        "Values longer than 1000 characters are cut.",
      );
    });

    it("says what the database said about a failed query", async () => {
      const result = await call("execute_query", {
        sql: "select * from missing_table",
      });
      expect(result.isError).toBe(true);
      expect(text(result)).toContain("Error (QUERY_FAILED)");
      expect(text(result)).toContain("missing_table");
    });

    it("rejects a statement type the user didn't allow, with a hint for MCP", async () => {
      const result = await call("execute_query", { sql: "delete from users" });
      expect(result.isError).toBe(true);
      expect(text(result)).toContain("NOT_PERMITTED");
      expect(text(result)).toContain("`request_access`");
      expect(text(result)).not.toContain("bks request-access");
    });

    it("waits for the user to confirm, and shows the SQL the user ran instead", async () => {
      const result = call("execute_query", { sql: "explain select 1" });
      await vi.waitFor(() => expect(confirm).toBeDefined());
      confirm.resolve({ allowed: true, editedSql: "select 42 as answer" });
      const output = text(await result);
      expect(output).toContain("The user edited the query and ran this instead");
      expect(output).toContain("42");
    });

    it("fails when the user doesn't confirm", async () => {
      const result = call("execute_query", { sql: "explain select 1" });
      await vi.waitFor(() => expect(confirm).toBeDefined());
      confirm.resolve({ allowed: false });
      expect(text(await result)).toContain("ACTION_DENIED");
    });

    it("opens a query tab and switches back to it", async () => {
      const opened = await call("open_tab", { sql: "select 1" });
      expect(text(opened)).toBe(
        `Opened query tab ${tabs.length} in Beekeeper Studio.`,
      );
      expect(tabs.at(-1)).toEqual({ tab: "query", sql: "select 1" });

      const switched = await call("switch_tab", { tab_id: tabs.length });
      expect(switched.isError).toBeFalsy();
      const missing = await call("switch_tab", { tab_id: 999 });
      expect(text(missing)).toContain("No open tab with id 999.");
    });

    it("checks the arguments before calling the app", async () => {
      const result = await call("execute_query", {});
      expect(result.isError).toBe(true);
      const update = await call("update_saved_query", { id: 1 });
      expect(text(update)).toContain("Pass a new `title`, new `sql`, or both.");
    });
  });
});
