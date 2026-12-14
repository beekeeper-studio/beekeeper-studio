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
import fs from "fs";
import os from "os";
import path from "path";
import { Readable } from "stream";
import { SqliteClient } from "@/lib/db/clients/sqlite";
import { CliServer } from "@/services/cliServer/CliServer";
import { CliRendererClient } from "@/services/cliServer/CliRendererClient";
import {
  RendererMethods,
  type OpenTabParams as RendererOpenTabParams,
  type RunQueryTabParams,
  type SelectRangeParams,
} from "@/lib/utility/RendererMethods";
import { newState, state } from "@/handlers/handlerState";
import { createProgram } from "@/cli/program";
import { abortOnInterrupt } from "@/cli/interrupt";

vi.mock("../../../../../rpc/src/process", () => ({
  listProcessAncestry: () => [],
  findBksProcess: () => ({ pid: 1000, name: "Test Runner" }),
}));
import { SocketServerPort, RpcServer } from "@beekeeperstudio/rpc";
import {
  CliError,
  ActionAnswer,
  type ActionRequest,
} from "@beekeeperstudio/client";
import type { TransportOpenTab } from "@/common/transport/TransportOpenTab";
import { getDialectData } from "@shared/lib/dialects";

const socketPath =
  process.platform === "win32"
    ? `\\\\.\\pipe\\bks-cli-it-${process.pid}`
    : path.join(os.tmpdir(), `bks-cli-it-${process.pid}.sock`);

let requests = 0;

/** Runs `command` against the test server and returns what it printed. */
async function shell(command: string, signal?: AbortSignal) {
  let out = "";
  let err = "";
  const before = requests;
  const words = command.split(" ").slice(1);
  let error = null;
  try {
    await createProgram({
      version: "1.2.3",
      preventExit: true,
      signal,
      output: {
        writeOut: (str) => (out += str),
        writeErr: (str) => (err += str),
      },
    }).parseAsync([...words, "--socket", socketPath], {
      from: "user",
    });
  } catch (e) {
    error = e;
  }
  return {
    out,
    err,
    error,
    sent: requests > before,
    json: () => JSON.parse(out),
  };
}

describe("bks", () => {
  const channel = new MessageChannel();
  const rendererServer = new RpcServer<RendererMethods>(channel.port1);

  let token: string | undefined;
  let sqlite: SqliteClient;
  let socket: SocketServerPort;
  let utilityServer: CliServer;

  beforeAll(async () => {
    // Start socket transport
    socket = new SocketServerPort({ socketPath });
    socket.on("requestHandled", () => {
      requests++;
    });
    await socket.start();

    utilityServer = new CliServer({
      bksConfig: { cliSystem: { disabled: false } },
      port: socket,
    });
    utilityServer.initialize();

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

    // Connect to a database
    newState("test-state");
    state("test-state").connection = sqlite;
    state("test-state").usedConfig = {
      id: 1,
      name: "Local Dev",
      connectionType: "sqlite",
      readOnlyMode: false,
    } as any;
    state("test-state").database = ":memory:";
    state("test-state").dialectData = getDialectData("sqlite");
    state("test-state").rendererClient = new CliRendererClient(
      channel.port2,
      state("test-state"),
    );
  });

  afterAll(async () => {
    await socket?.stop();
    await sqlite?.disconnect();
  });

  beforeEach(() => {
    rendererServer.unregisterAll();
    state("test-state").cliClients = [];
    token = undefined;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("approval", () => {
    it("works with approval", async () => {
      rendererServer.addMethod("cli/requestAccess", async () => ({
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
        executeQueryInformation: "deny",
        executeQueryModification: "deny",
        executeQueryAnonBlock: "deny",
        executeQueryUnknown: "deny",
        openTab: "deny",
        switchTab: "deny",
        listTabs: "deny",
        getTab: "deny",
        openTableTab: "deny",
        openTableStructureTab: "deny",
        openSavedQueryTab: "deny",
        updateTab: "deny",
        runQueryTab: "deny",
        closeTab: "deny",
        getQueryTabResult: "deny",
        selectQueryTabResult: "deny",
        getTableTabData: "deny",
        selectTableTabData: "deny",
        listSavedQueries: "deny",
        getSavedQuery: "deny",
        createSavedQuery: "deny",
        updateSavedQuery: "deny",
        deleteSavedQuery: "deny",
      }));

      token = (await shell("bks r")).json().token;
      const result = await shell(`bks schemas -t ${token}`);
      expect(result.err).toBeFalsy();
      expect(result.json()).toStrictEqual({ schemas: [] });
      expect(state("test-state").cliClients.length).toBe(1);
    });

    it("prints the token and stops working once revoked", async () => {
      // @ts-expect-error only the token matters here
      rendererServer.addMethod("cli/requestAccess", async () => ({}));

      const approved = await shell("bks r");
      token = approved.json().token;
      expect(token).toMatch(/^bks_/);

      const revoked = await shell(`bks revoke ${token}`);
      expect(revoked.err).toBe("");
      expect(state("test-state").cliClients.length).toBe(0);

      const result = await shell(`bks schemas -t ${token}`);
      expect(result.err).toContain("INVALID_TOKEN");
    });

    it("rejects a token the app didn't make", async () => {
      token = "bks_made_up";
      const result = await shell(`bks schemas -t ${token}`);
      expect(result.err).toContain("INVALID_TOKEN");
    });

    it("does not work without approval", async () => {
      const result = await shell("bks schemas");
      expect(result.err).toContain("NOT_APPROVED");
      expect(state("test-state").cliClients.length).toBe(0);
    });

    it("fails when the user denies", async () => {
      rendererServer.addMethod("cli/requestAccess", async () => {
        throw new CliError("APPROVAL_DENIED", "Denied.");
      });
      const result = await shell("bks request-access");
      expect(result.err).toContain("APPROVAL_DENIED");
      expect(result.err).not.toContain("--help");
    });

    it("points to --help only when the command was typed wrong", async () => {
      const result = await shell("bks request-access --bogus");
      expect(result.err).toContain("--help");
    });
  });

  describe("Ctrl+C", () => {
    let listenersBefore: NodeJS.SignalsListener[];

    beforeEach(() => {
      listenersBefore = process.listeners("SIGINT");
      vi.spyOn(process.stderr, "write").mockImplementation(() => true);
      vi.spyOn(process, "exit").mockImplementation(() => undefined as never);
      rendererServer.addMethod(
        "cli/requestAccess",
        () => new Promise<never>(() => undefined),
      );
    });

    afterEach(() => {
      for (const listener of process.listeners("SIGINT")) {
        if (!listenersBefore.includes(listener)) {
          process.off("SIGINT", listener);
        }
      }
    });

    it("cancels the request on the first interruption and waits for the app's reply", async () => {
      const promise = shell("bks request-access", abortOnInterrupt());

      process.emit("SIGINT");
      const result = await promise;

      expect(process.exit).not.toHaveBeenCalled();
      expect(result.error?.exitCode).toBe(130);
      expect(result.err).toContain("The request was cancelled.");
    });

    it("exits on the second interruption without waiting for the app", async () => {
      let settled = false;
      const result = shell("bks request-access", abortOnInterrupt());
      result.finally(() => (settled = true));

      process.emit("SIGINT");
      expect(settled).toBe(false);
      process.emit("SIGINT");
      expect(process.exit).toHaveBeenCalledWith(130);
      expect(settled).toBe(false);

      await result;
    });
  });

  describe("commands", () => {
    /** Every tab the app asked the renderer to open, in order; a tab's id is its position. */
    const created: RendererOpenTabParams[] = [];

    beforeEach(async () => {
      rendererServer.addMethod("cli/requestAccess", async () => ({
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
        executeQueryInformation: "deny",
        executeQueryModification: "deny",
        executeQueryAnonBlock: "deny",
        executeQueryUnknown: "deny",
        openTab: "allow",
        switchTab: "allow",
        listTabs: "allow",
        getTab: "allow",
        openTableTab: "allow",
        openTableStructureTab: "allow",
        openSavedQueryTab: "allow",
        updateTab: "allow",
        runQueryTab: "allow",
        closeTab: "allow",
        getQueryTabResult: "allow",
        selectQueryTabResult: "allow",
        getTableTabData: "allow",
        selectTableTabData: "allow",
        listSavedQueries: "deny",
        getSavedQuery: "deny",
        createSavedQuery: "deny",
        updateSavedQuery: "deny",
        deleteSavedQuery: "deny",
      }));
      rendererServer.addMethod("coreTabs/openTab", async (params) => {
        created.push(params);
        return created.length;
      });
      rendererServer.addMethod("coreTabs/switchTab", async ({ tabId }) => {
        if (tabId > created.length) {
          throw new Error(`No open tab with id ${tabId}.`);
        }
      });
      token = (await shell("bks r")).json().token;
    });

    it("lists the open connections", async () => {
      const result = await shell("bks connections");
      expect(result.json().connections).toEqual([
        expect.objectContaining({ name: "Local Dev" }),
      ]);
    });

    it("leaves out the file path of a file based database", async () => {
      const result = await shell("bks connections");
      expect(result.json().connections[0]).not.toHaveProperty(
        "defaultDatabase",
      );
    });

    it("lists tables", async () => {
      const result = await shell(`bks tables -t ${token}`);
      const names = result.json().tables.map((e) => e.name);
      expect(names).toEqual(["orders", "users"]);
    });

    it("lists views", async () => {
      const result = await shell(`bks views -t ${token}`);
      const names = result.json().views.map((e) => e.name);
      expect(names).toEqual(["recent_users"]);
    });

    it("keeps a dotted name whole when --schema is given", async () => {
      const result = await shell(
        `bks columns main.users --schema main -t ${token}`,
      );
      expect(result.err).toContain("main.users");
    });

    it.each([
      ["columns", "commander.missingArgument"],
      ["columns a b", "commander.excessArguments"],
    ])("needs exactly one table name: %s", async (command, code) => {
      const result = await shell(`bks ${command} -t ${token}`);
      expect(result.error?.code).toBe(code);
      expect(result.sent).toBe(false);
    });

    it("keeps numeric looking names as text", async () => {
      const result = await shell(`bks columns 2024 -t ${token}`);
      expect(result.err).toContain('"2024"');
    });

    it("reads sql from a file", async () => {
      const file = path.join(os.tmpdir(), `bks-cli-it-${process.pid}.sql`);
      fs.writeFileSync(file, "select email from users where id = 2");
      try {
        await shell(`bks query-tab create --file ${file} -t ${token}`);
        expect(created.at(-1)).toEqual({
          tab: "query",
          sql: "select email from users where id = 2",
        });
      } finally {
        fs.rmSync(file, { force: true });
      }
    });

    it("says the --file can't be read instead of printing a stack trace", async () => {
      const result = await shell(
        `bks query-tab create --file /nonexistent/report.sql -t ${token}`,
      );
      expect(result.err).toContain(
        "error: cannot read /nonexistent/report.sql: no such file",
      );
      expect(result.err).not.toContain("at ");
      expect(result.sent).toBe(false);
    });

    it("reads sql from stdin", async () => {
      vi.spyOn(process, "stdin", "get").mockReturnValue(
        Readable.from(["select count(*) as n from users"]) as any,
      );
      await shell(`bks query-tab create - -t ${token}`);
      expect(created.at(-1)).toEqual({
        tab: "query",
        sql: "select count(*) as n from users",
      });
    });

    it("needs something to change for saved-query update", async () => {
      const result = await shell(`bks saved-query update 3 -t ${token}`);
      expect(result.err).toContain("pass a new --title, new SQL, or both");
      expect(result.sent).toBe(false);
      const invalidId = await shell(`bks saved-query get abc -t ${token}`);
      expect(invalidId.sent).toBe(false);
    });

    it("needs a valid id for saved-query delete", async () => {
      const invalidId = await shell(`bks saved-query delete abc -t ${token}`);
      expect(invalidId.sent).toBe(false);
      const missingId = await shell(`bks saved-query delete -t ${token}`);
      expect(missingId.sent).toBe(false);
    });

    it("rejects sql given both ways", async () => {
      const result = await shell(
        `bks query-tab create select 1 --file x.sql -t ${token}`,
      );
      expect(result.err).toContain("not both");
      expect(result.sent).toBe(false);
    });

    it("opens a query tab with or without sql", async () => {
      await shell(
        `bks query-tab create select count(*) from users -t ${token}`,
      );
      await shell(`bks query-tab create -t ${token}`);
      expect(created.slice(-2)).toEqual([
        { tab: "query", sql: "select count(*) from users" },
        { tab: "query" },
      ]);
    });

    it("opens a query tab through the open alias", async () => {
      await shell(`bks query-tab open select 1 -t ${token}`);
      expect(created.at(-1)).toEqual({ tab: "query", sql: "select 1" });
    });

    it("prints the created tab", async () => {
      const result = await shell(`bks query-tab create select 1 -t ${token}`);
      expect(result.json()).toEqual({ tabId: created.length });
    });

    it("switches to a tab by the id query-tab create printed", async () => {
      const tabId = (await shell(`bks query-tab create -t ${token}`)).json()
        .tabId;
      const result = await shell(`bks tab focus ${tabId} -t ${token}`);
      expect(result.error).toBeNull();
      expect(result.out).toBe("");
      const missing = await shell(`bks tab focus 999 -t ${token}`);
      expect(missing.error?.message).toContain(
        "Error (INTERNAL): No open tab with id 999.",
      );
    });

    it.each(["-v", "--version"])("prints the version: %s", async (flag) => {
      const result = await shell(`bks ${flag}`);
      expect(result.out).toBe("1.2.3\n");
      expect(result.sent).toBe(false);
    });

    it("prints the result as one line of JSON by default and fails on an error reply", async () => {
      const result = await shell(`bks schemas -t ${token}`);
      expect(result.out.trimEnd()).not.toContain("\n");
      expect(JSON.parse(result.out)).toMatchObject({ schemas: [] });
      const missing = await shell(`bks columns nothing -t ${token}`);
      expect(missing.out).toBe("");
      expect(missing.err).toContain("NOT_FOUND");
    });

    it("runs a query from its words", async () => {
      const result = (
        await shell(`bks query select name from users order by id -t ${token}`)
      ).json();
      expect(result.results[0].rows).toEqual([
        { name: "Ann" },
        { name: "Bob" },
      ]);
    });

    it("needs sql for a query", async () => {
      const result = await shell(`bks query -t ${token}`);
      expect(result.err).toContain("query needs SQL");
      expect(result.sent).toBe(false);
    });

    it("rejects statements the client was not granted", async () => {
      const result = await shell(`bks query delete from users -t ${token}`);
      expect(result.err).toContain("NOT_PERMITTED");
      const check = (
        await shell(`bks query select count(*) as n from users -t ${token}`)
      ).json();
      expect(check.results[0].rows).toEqual([{ n: 2 }]);
    });

    it("points to a typo before permissions when the sql can't be recognised", async () => {
      const result = await shell(`bks query selec 1 -t ${token}`);
      expect(result.err).toContain("could not be recognised");
      expect(result.err).toContain("Check the SQL for typos first.");
    });

    it("prints markdown", async () => {
      const query = await shell(
        `bks query select name from users order by id -f md -t ${token}`,
      );
      expect(query.out).toContain("## Result (SELECT, 2 rows)");
      expect(query.out).toMatch(/\| Ann +\|/);

      expect((await shell("bks connections -f md")).out).toMatch(
        /\| Local Dev +\|/,
      );
      const entities = await shell(`bks views -f md -t ${token}`);
      expect(entities.out).toMatch(/\| recent_users +\|/);
      const keys = await shell(`bks keys users -f md -t ${token}`);
      expect(keys.out).toContain("# users (table)");
      expect(keys.out).toContain("## Primary key\nid");
    });

    it("rejects an unknown format", async () => {
      const result = await shell("bks connections --format xml");
      expect(result.error?.code).toBe("commander.invalidArgument");
      expect(result.sent).toBe(false);
    });

    it.each(["--help", "help", "tables -h"])(
      "prints help: %s",
      async (command) => {
        const result = await shell(`bks ${command}`);
        expect(result.error?.exitCode).toBe(0);
        expect(result.out).toContain("Usage: bks");
        expect(result.sent).toBe(false);
      },
    );

    it.each([
      ["frobnicate", "commander.unknownCommand"],
      ["tables --verbose", "commander.unknownOption"],
      ["connections extra", "commander.excessArguments"],
      ["connections --file x.sql", "commander.unknownOption"],
      ["tables -T table", "commander.unknownOption"],
    ])(
      "rejects bad usage without contacting the app: %s",
      async (command, code) => {
        const result = await shell(`bks ${command}`);
        expect(result.error?.code).toBe(code);
        expect(result.sent).toBe(false);
      },
    );
  });

  describe("tab", () => {
    /** The tabs the fake app has open. */
    let tabs: TransportOpenTab[];
    let opened: { method: string; params: unknown }[];
    let ran: RunQueryTabParams[];
    let selections: SelectRangeParams[];
    let confirmed: ActionRequest[];

    function open(method: string, tab: Partial<TransportOpenTab>) {
      return async (params: unknown) => {
        opened.push({ method, params });
        const id = tabs.length + 1;
        tabs.push({ id, position: id, active: false, unsavedChanges: false, ...tab } as TransportOpenTab);
        return id;
      };
    }

    beforeEach(async () => {
      tabs = [
        { id: 1, tabType: "query", title: "Query #1", position: 0, active: true, unsavedChanges: true, unsavedQueryText: "select * from users" },
        { id: 2, tabType: "table", title: "users", position: 1, active: false, unsavedChanges: false, tableName: "users" },
        { id: 3, tabType: "query", title: "Writes", position: 2, active: false, unsavedChanges: false, unsavedQueryText: "delete from users" },
        { id: 4, tabType: "query", title: "Explains", position: 3, active: false, unsavedChanges: false, unsavedQueryText: "explain select 1" },
      ] as TransportOpenTab[];
      opened = [];
      ran = [];
      selections = [];
      confirmed = [];
      // @ts-expect-error only the tab permissions and a few query ones matter here
      rendererServer.addMethod("cli/requestAccess", async () => ({
        executeQueryListing: "allow",
        executeQueryInformation: "always-ask",
        executeQueryModification: "deny",
        listTabs: "allow",
        getTab: "allow",
        openTableTab: "allow",
        openTableStructureTab: "allow",
        openSavedQueryTab: "allow",
        updateTab: "allow",
        runQueryTab: "allow",
        closeTab: "deny",
        getQueryTabResult: "allow",
        selectQueryTabResult: "allow",
        getTableTabData: "allow",
        selectTableTabData: "allow",
      }));
      rendererServer.addMethod("cli/confirmAction", async (request) => {
        confirmed.push(request);
        return { allowed: true };
      });
      rendererServer.addMethod("tabs/list", async () => tabs);
      rendererServer.addMethod(
        "coreTabs/openTableTab",
        open("openTableTab", { tabType: "table", title: "t" }),
      );
      rendererServer.addMethod(
        "coreTabs/openTableStructureTab",
        open("openTableStructureTab", { tabType: "table-properties", title: "t" }),
      );
      rendererServer.addMethod("tabs/update", async ({ tabId, sql }) => {
        tabs.find((t) => t.id === tabId).unsavedQueryText = sql;
      });
      for (const tab of tabs) {
        rendererServer.addMethod(
          "tabQueryEditor/{tabId}/getResult",
          async ({ selected }) => ({
            resultIndex: 0,
            ranges: selected
              ? [{ columns: ["id", "data"], rows: [[1, new Uint8Array([0xbe, 0xef])]] }]
              : [{ columns: ["id", "data"], rows: [[1, new Uint8Array([0xbe, 0xef])], [2, null]] }],
          }),
          { values: { tabId: tab.id } },
        );
        rendererServer.addMethod(
          "tabQueryEditor/{tabId}/selectRange",
          async (params) => {
            selections.push(params);
            return { resultIndex: 0, ranges: [{ columns: ["id"], rows: [[1]] }] };
          },
          { values: { tabId: tab.id } },
        );
        rendererServer.addMethod(
          "tableTable/{tabId}/getData",
          async ({ selected }) => ({
            ranges: selected
              ? [{ columns: ["name"], rows: [["Andy"]] }]
              : [{ columns: ["id", "name"], rows: [[1, "Andy"], [2, "Bob"]] }],
          }),
          { values: { tabId: tab.id } },
        );
        rendererServer.addMethod(
          "tableTable/{tabId}/selectRange",
          async (params) => {
            selections.push(params);
            return { ranges: [{ columns: ["name"], rows: [["Andy"]] }] };
          },
          { values: { tabId: tab.id } },
        );
        rendererServer.addMethod(
          "tabQueryEditor/{tabId}/runAll",
          async (params) => {
            ran.push(params);
            return { status: "succeeded", resultCount: 1 };
          },
          { values: { tabId: tab.id } },
        );
      }
      token = (await shell("bks r")).json().token;
    });

    it("lists the tabs without their sql", async () => {
      const result = (await shell(`bks tab list -t ${token}`)).json();
      expect(result.tabs).toHaveLength(4);
      expect(result.tabs[0]).toEqual({
        id: 1,
        type: "query",
        title: "Query #1",
        active: true,
        unsaved: true,
      });
    });

    it("lists the tabs as markdown", async () => {
      const result = await shell(`bks tab list -f md -t ${token}`);
      expect(result.out).toContain("| 2  | table | users");
    });

    it("prints one tab with its sql", async () => {
      const result = (await shell(`bks query-tab get 1 -t ${token}`)).json();
      expect(result.tab.sql).toBe("select * from users");
      const missing = await shell(`bks query-tab get 99 -t ${token}`);
      expect(missing.err).toContain("Error (NOT_FOUND): No open tab with id 99.");
    });

    it("opens a table tab with a raw filter", async () => {
      const result = await shell(
        `bks table-tab create USERS --where name_like_'A%' -t ${token}`,
      );
      expect(result.json()).toEqual({ tabId: 5 });
      expect(opened).toEqual([
        {
          method: "openTableTab",
          params: {
            name: "users",
            schema: undefined,
            entityType: "table",
            filters: "name_like_'A%'",
          },
        },
      ]);
    });

    it("opens a table tab with filter builder rows", async () => {
      const filters = JSON.stringify([
        { field: "ID", type: ">", value: 1 },
        { field: "name", type: "in", value: ["Ann", "Bob"], op: "OR" },
        { field: "email", type: "is", value: "x" },
      ]);
      const result = await shell(
        `bks table-tab create users --filters ${filters} -t ${token}`,
      );
      expect(result.err).toBe("");
      expect(opened[0].params).toMatchObject({
        filters: [
          { field: "id", type: ">", value: "1", op: "AND" },
          { field: "name", type: "in", value: ["Ann", "Bob"], op: "OR" },
          { field: "email", type: "is", op: "AND" },
        ],
      });
    });

    it.each([
      [`[{"field":"nope","type":"="}]`, 'has no column named "nope"'],
      [`[{"field":"id","type":"~"}]`, 'Filter row 1: Unknown filter type "~"'],
      [`[{"field":"id","type":"=","value":["1"]}]`, 'only "in" and "not in" take'],
      [`[]`, "The list of filter rows is empty."],
    ])("rejects bad filters: %s", async (filters, message) => {
      const result = await shell(
        `bks table-tab create users --filters ${filters} -t ${token}`,
      );
      expect(result.err).toContain(message);
      expect(opened).toEqual([]);
    });

    it("opens the structure of a table", async () => {
      const result = await shell(`bks structure-tab create orders -t ${token}`);
      expect(result.json()).toEqual({ tabId: 5 });
      expect(opened[0]).toEqual({
        method: "openTableStructureTab",
        params: { name: "orders", schema: undefined, entityType: "table" },
      });
      const missing = await shell(`bks structure-tab create nope -t ${token}`);
      expect(missing.err).toContain("NOT_FOUND");
    });

    it("needs a saved query id to open a saved query tab", async () => {
      const result = await shell(`bks query-tab create --saved-query abc -t ${token}`);
      expect(result.error?.code).toBe("commander.invalidArgument");
      expect(result.sent).toBe(false);
    });

    it("replaces the sql of a query tab", async () => {
      const result = await shell(`bks query-tab update 1 select 2 -t ${token}`);
      expect(result.err).toBe("");
      expect(tabs[0].unsavedQueryText).toBe("select 2");
      const notQuery = await shell(`bks query-tab update 2 select 2 -t ${token}`);
      expect(notQuery.err).toContain("Tab 2 is a table tab, not a query tab.");
    });

    it("runs a query tab in the app and prints only how it went", async () => {
      const result = (await shell(`bks query-tab run 1 -t ${token}`)).json();
      expect(result).toEqual({ tabId: 1, status: "succeeded", resultCount: 1 });
      expect(ran).toEqual([{ tabId: 1, sql: "select * from users" }]);
    });

    it("runs a query tab only with the query permissions", async () => {
      const denied = await shell(`bks query-tab run 3 -t ${token}`);
      expect(denied.err).toContain("NOT_PERMITTED");

      await shell(`bks query-tab run 4 -t ${token}`);
      expect(confirmed).toEqual([
        expect.objectContaining({ sql: "explain select 1" }),
      ]);
      expect(ran).toEqual([{ tabId: 4, sql: "explain select 1" }]);
    });

    it("prints the whole result of a query tab by default", async () => {
      const result = (await shell(`bks query-tab-result get 1 -t ${token}`)).json();
      expect(result.ranges).toEqual([
        {
          columns: ["id", "data"],
          rows: [[1, { type: "binary", encoding: "hex", data: "beef" }], [2, null]],
        },
      ]);
      const all = (await shell(`bks query-tab-result get 1 --all -t ${token}`)).json();
      expect(all).toEqual(result);
    });

    it("rejects --selected with --all", async () => {
      const both = await shell(`bks query-tab-result get 1 --selected --all -t ${token}`);
      expect(both.error?.code).toBe("commander.conflictingOption");
    });

    it("prints the selected cells of a query tab", async () => {
      const result = (await shell(`bks query-tab-result get 1 --selected -t ${token}`)).json();
      expect(result).toEqual({
        tabId: 1,
        resultIndex: 0,
        ranges: [
          {
            columns: ["id", "data"],
            rows: [[1, { type: "binary", encoding: "hex", data: "beef" }]],
          },
        ],
      });
      const notQuery = await shell(`bks query-tab-result get 2 -t ${token}`);
      expect(notQuery.err).toContain("not a query tab");
    });

    it("selects cells in a query tab's result", async () => {
      const result = (
        await shell(`bks query-tab-result select 1 --rows 2:5 --columns id,name -t ${token}`)
      ).json();
      expect(selections).toEqual([{ tabId: 1, fromRow: 2, toRow: 5, columns: ["id", "name"] }]);
      expect(result).toEqual({ tabId: 1, resultIndex: 0, ranges: [{ columns: ["id"], rows: [[1]] }] });
      const badRows = await shell(`bks query-tab-result select 1 --rows 5:2 -t ${token}`);
      expect(badRows.error?.code).toBe("commander.invalidArgument");
      const noRows = await shell(`bks query-tab-result select 1 -t ${token}`);
      expect(noRows.error?.code).toBe("commander.missingMandatoryOptionValue");
    });

    it("prints the rows a table tab shows", async () => {
      const result = (await shell(`bks table-tab get 2 -t ${token}`)).json();
      expect(result).toEqual({
        tabId: 2,
        ranges: [{ columns: ["id", "name"], rows: [[1, "Andy"], [2, "Bob"]] }],
      });
      const selected = (await shell(`bks table-tab get 2 --selected -t ${token}`)).json();
      expect(selected.ranges).toEqual([{ columns: ["name"], rows: [["Andy"]] }]);
      const notTable = await shell(`bks table-tab get 1 -t ${token}`);
      expect(notTable.err).toContain("not a table tab");
    });

    it("selects cells in a table tab", async () => {
      const result = (await shell(`bks table-tab select 2 --rows 3 -t ${token}`)).json();
      expect(selections).toEqual([{ tabId: 2, fromRow: 3, toRow: 3 }]);
      expect(result.ranges).toEqual([{ columns: ["name"], rows: [["Andy"]] }]);
    });

    it("takes the negative ids of tabs on a connection that isn't saved", async () => {
      tabs.push({ id: -3, tabType: "query", title: "Unsaved", position: 9, active: false, unsavedChanges: false, unsavedQueryText: "select 1" } as TransportOpenTab);
      const result = (await shell(`bks query-tab get -3 -t ${token}`)).json();
      expect(result.tab.title).toBe("Unsaved");
      const zero = await shell(`bks query-tab get 0 -t ${token}`);
      expect(zero.error?.code).toBe("commander.invalidArgument");
    });

    it("needs its own permission for each tab action", async () => {
      const result = await shell(`bks tab close 1 -t ${token}`);
      expect(result.err).toContain(
        "This client is not allowed to close tabs on this connection.",
      );
    });
  });

  describe("query permissions", () => {
    let resolvers: PromiseWithResolvers<ActionAnswer> | undefined;

    async function allow() {
      await vi.waitFor(() => expect(resolvers).toBeDefined());
      resolvers.resolve({ allowed: true });
    }

    async function deny() {
      await vi.waitFor(() => expect(resolvers).toBeDefined());
      resolvers.resolve({ allowed: false });
    }

    beforeEach(async () => {
      // @ts-expect-error we just need a few permissions
      rendererServer.addMethod("cli/requestAccess", async () => ({
        executeQueryListing: "allow",
        executeQueryInformation: "always-ask",
        executeQueryModification: "deny",
      }));
      rendererServer.addMethod("cli/confirmAction", async () => {
        resolvers = Promise.withResolvers();
        return await resolvers.promise;
      });
      resolvers = undefined;
      token = (await shell("bks r")).json().token;
    });

    it("allow: runs", async () => {
      const result = await shell(`bks query select 1 -t ${token}`);
      expect(result.err).toBe("");
    });

    it("always-ask: runs when allowed", async () => {
      const result = shell(`bks query explain select 1 -t ${token}`);
      await allow();
      expect((await result).err).toBe("");
    });

    it("always-ask: fails when denied", async () => {
      const result = shell(`bks query explain select 1 -t ${token}`);
      await deny();
      expect((await result).err).toContain("ACTION_DENIED");
    });

    it("allow + always-ask: runs when allowed", async () => {
      const result = shell(`bks query select 1; explain select 1 -t ${token}`);
      await allow();
      expect((await result).err).toBe("");
    });

    it("allow + always-ask: fails when denied", async () => {
      const result = shell(`bks query select 1; explain select 1 -t ${token}`);
      await deny();
      expect((await result).err).toContain("ACTION_DENIED");
    });

    it("deny: fails without asking", async () => {
      const result = await shell(`bks query delete from users -t ${token}`);
      expect(result.err).toContain("NOT_PERMITTED");
    });

    it("allow + deny: fails without asking", async () => {
      const result = await shell(
        `bks query select 1; delete from users -t ${token}`,
      );
      expect(result.err).toContain("NOT_PERMITTED");
    });

    it("always-ask + deny: fails without asking", async () => {
      const result = await shell(
        `bks query explain select 1; delete from users -t ${token}`,
      );
      expect(result.err).toContain("NOT_PERMITTED");
    });

    it("allow + always-ask + deny: fails without asking", async () => {
      const result = await shell(
        `bks query select 1; explain select 1; delete from users -t ${token}`,
      );
      expect(result.err).toContain("NOT_PERMITTED");
    });
  });
});
