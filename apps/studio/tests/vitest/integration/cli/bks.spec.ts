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
import {
  RendererMethods,
  type OpenTabParams as RendererOpenTabParams,
} from "@/lib/utility/RendererMethods";
import { newState, state } from "@/handlers/handlerState";
import { createProgram } from "@/cli/program";
import { abortOnInterrupt } from "@/cli/interrupt";

vi.mock("../../../../../rpc/src/process", () => ({
  listProcessAncestry: () => [],
  findBksProcess: () => ({ pid: 1000, name: "Test Runner" }),
}));
import { ActionAnswer, CliError } from "@beekeeperstudio/rpc";
import {
  SocketServerPort,
  RpcServer,
  RpcClient,
} from "@beekeeperstudio/rpc/internal";
import { getDialectData } from "@shared/lib/dialects";

const socketPath =
  process.platform === "win32"
    ? `\\\\.\\pipe\\bks-cli-it-${process.pid}`
    : path.join(os.tmpdir(), `bks-cli-it-${process.pid}.sock`);

class TestCliServer extends CliServer {
  getSavedQueries(_params: unknown): Promise<never> {
    return new Promise<never>(() => { });
  }
}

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
  const rendererClient = new RpcClient<RendererMethods>(channel.port2);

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

    utilityServer = new TestCliServer({
      bksConfig: { cliSystem: { disabled: false } },
      port: socket,
    });
    utilityServer.initialize();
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
    state("test-state").rendererClient = rendererClient;
  });

  afterAll(async () => {
    await socket?.stop();
    await sqlite?.disconnect();
  });

  beforeEach(() => {
    rendererServer.unregisterAll();
    state("test-state").approvedCliClients = [];
    token = undefined;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("approval", () => {
    it("works with approval", async () => {
      rendererServer.register("cli/requestAccess", async () => ({
        entitiesRead: "allow",
        columnsRead: "allow",
        relationsRead: "allow",
        listingQueriesRun: "allow",
        informationQueriesRun: "deny",
        modificationQueriesRun: "deny",
        anonBlockQueriesRun: "deny",
        unknownQueriesRun: "deny",
        openTabs: "deny",
        savedQueriesRead: "deny",
        savedQueriesWrite: "deny",
      }));

      token = (await shell("bks r")).json().token;
      const result = await shell(`bks schemas -t ${token}`);
      expect(result.err).toBeFalsy();
      expect(result.json()).toStrictEqual({ schemas: [] });
      expect(state("test-state").approvedCliClients.length).toBe(1);
    });

    it("prints the token and stops working once revoked", async () => {
      // @ts-expect-error only the token matters here
      rendererServer.register("cli/requestAccess", async () => ({}));

      const approved = await shell("bks r");
      token = approved.json().token;
      expect(token).toMatch(/^bks_/);

      const revoked = await shell(`bks revoke ${token}`);
      expect(revoked.err).toBe("");
      expect(state("test-state").approvedCliClients.length).toBe(0);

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
      expect(state("test-state").approvedCliClients.length).toBe(0);
    });

    it("fails when the user denies", async () => {
      rendererServer.register("cli/requestAccess", async () => {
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
    });

    afterEach(() => {
      for (const listener of process.listeners("SIGINT")) {
        if (!listenersBefore.includes(listener)) {
          process.off("SIGINT", listener);
        }
      }
    });

    it("cancels the request on the first interruption and waits for the app's reply", async () => {
      const promise = shell("bks saved-queries list", abortOnInterrupt());

      process.emit("SIGINT");
      const result = await promise;

      expect(process.exit).not.toHaveBeenCalled();
      expect(result.error?.exitCode).toBe(130);
      expect(result.err).toContain("The request was cancelled.");
    });

    it("exits on the second interruption without waiting for the app", async () => {
      let settled = false;
      const result = shell("bks saved-queries list", abortOnInterrupt());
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
      rendererServer.register("cli/requestAccess", async () => ({
        entitiesRead: "allow",
        columnsRead: "allow",
        relationsRead: "allow",
        listingQueriesRun: "allow",
        informationQueriesRun: "deny",
        modificationQueriesRun: "deny",
        anonBlockQueriesRun: "deny",
        unknownQueriesRun: "deny",
        openTabs: "allow",
        savedQueriesRead: "deny",
        savedQueriesWrite: "deny",
      }));
      rendererServer.register("cli/openTab", async (params) => {
        created.push(params);
        return created.length;
      });
      rendererServer.register("cli/switchTab", async ({ tabId }) => {
        if (tabId > created.length) {
          throw new CliError("NOT_FOUND", `No open tab with id ${tabId}.`);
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
      const names = result.json().entities.map((e) => e.name);
      expect(names).toEqual(["orders", "users"]);
    });

    it.each([
      ["entities -T table views", ["orders", "recent_users", "users"]],
      [
        "entities --type view --type table",
        ["orders", "recent_users", "users"],
      ],
      ["entities -T view", ["recent_users"]],
      ["entities", ["orders", "recent_users", "users"]],
    ])("lists entities of the given types: %s", async (command, expected) => {
      const result = await shell(`bks ${command} -t ${token}`);
      const names = result.json().entities.map((e) => e.name);
      expect(names.sort()).toEqual(expected);
    });

    it("rejects unknown entity types without contacting the app", async () => {
      const result = await shell(`bks entities -T sequence -t ${token}`);
      expect(result.error?.code).toBe("commander.invalidArgument");
      expect(result.sent).toBe(false);
    });

    it.each([
      ["structure users", "users"],
      ["structure main.users", "users"],
    ])("describes a table: %s", async (command, name) => {
      const result = (await shell(`bks ${command} -t ${token}`)).json();
      expect(result.name).toBe(name);
      expect(result.columns.map((c) => c.name)).toEqual([
        "id",
        "email",
        "name",
      ]);
    });

    it("warns that --schema is ignored on a database without schemas", async () => {
      const result = (
        await shell(`bks structure users --schema nope -t ${token}`)
      ).json();
      expect(result.warnings).toContain(
        "This connection has no schemas, so --schema was ignored.",
      );
    });

    it("keeps a dotted name whole when --schema is given", async () => {
      const result = await shell(
        `bks structure main.users --schema main -t ${token}`,
      );
      expect(result.err).toContain("main.users");
    });

    it.each([
      ["structure", "commander.missingArgument"],
      ["structure a b", "commander.excessArguments"],
    ])("needs exactly one name for structure: %s", async (command, code) => {
      const result = await shell(`bks ${command} -t ${token}`);
      expect(result.error?.code).toBe(code);
      expect(result.sent).toBe(false);
    });

    it("keeps numeric looking names as text", async () => {
      const result = await shell(`bks structure 2024 -t ${token}`);
      expect(result.err).toContain('"2024"');
    });

    it("reads sql from a file", async () => {
      const file = path.join(os.tmpdir(), `bks-cli-it-${process.pid}.sql`);
      fs.writeFileSync(file, "select email from users where id = 2");
      try {
        await shell(`bks create-tab query --file ${file} -t ${token}`);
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
        `bks create-tab query --file /nonexistent/report.sql -t ${token}`,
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
      await shell(`bks create-tab query - -t ${token}`);
      expect(created.at(-1)).toEqual({
        tab: "query",
        sql: "select count(*) as n from users",
      });
    });

    it.each([
      ["create-tab chart", "commander.unknownCommand"],
      ["create-tab table users", "commander.unknownCommand"],
      ["create-tab query --schema public", "commander.unknownOption"],
    ])("rejects bad create-tab usage: %s", async (command, code) => {
      const result = await shell(`bks ${command} -t ${token}`);
      expect(result.error?.code).toBe(code);
      expect(result.sent).toBe(false);
    });

    it("needs something to change for saved-queries update", async () => {
      const result = await shell(`bks saved-queries update 3 -t ${token}`);
      expect(result.err).toContain("pass a new --title, new SQL, or both");
      expect(result.sent).toBe(false);
      const invalidId = await shell(`bks saved-queries get abc -t ${token}`);
      expect(invalidId.sent).toBe(false);
    });

    it("rejects sql given both ways", async () => {
      const result = await shell(
        `bks create-tab query select 1 --file x.sql -t ${token}`,
      );
      expect(result.err).toContain("not both");
      expect(result.sent).toBe(false);
    });

    it("opens a query tab with or without sql", async () => {
      await shell(
        `bks create-tab query select count(*) from users -t ${token}`,
      );
      await shell(`bks create-tab query -t ${token}`);
      expect(created.slice(-2)).toEqual([
        { tab: "query", sql: "select count(*) from users" },
        { tab: "query" },
      ]);
    });

    it("prints the created tab", async () => {
      const result = await shell(`bks create-tab query select 1 -t ${token}`);
      expect(result.json()).toEqual({ tabId: created.length });
    });

    it("switches to a tab by the id create-tab query printed", async () => {
      const tabId = (await shell(`bks create-tab query -t ${token}`)).json()
        .tabId;
      const result = await shell(`bks switch-tab ${tabId} -t ${token}`);
      expect(result.error).toBeNull();
      expect(result.out).toBe("");
      const missing = await shell(`bks switch-tab 999 -t ${token}`);
      expect(missing.error?.message).toContain(
        "Error (NOT_FOUND): No open tab with id 999.",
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
      const missing = await shell(`bks structure nothing -t ${token}`);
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
      const entities = await shell(`bks entities -f md -t ${token}`);
      expect(entities.out).toMatch(/\| recent_users +\| view +\|/);
      const structure = await shell(`bks structure users -f md -t ${token}`);
      expect(structure.out).toContain("# users (table)");
      expect(structure.out).toContain("## Columns");
      expect(structure.out).toContain("## Primary key");
      expect(structure.out).toContain("```sql");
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
      rendererServer.register("cli/requestAccess", async () => ({
        listingQueriesRun: "allow",
        informationQueriesRun: "always-ask",
        modificationQueriesRun: "deny",
      }));
      rendererServer.register("cli/confirmAction", async () => {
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
