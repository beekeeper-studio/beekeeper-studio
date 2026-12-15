// @vitest-environment node
import net from "net";
import os from "os";
import path from "path";
import {
  Client,
  type CallToolResult,
  type ClientOptions,
} from "@modelcontextprotocol/client";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { RendererMethods } from "@/lib/utility/RendererMethods";
import {
  RpcClient,
  RpcServer,
  SocketServerPort,
} from "@beekeeperstudio/rpc";
import {
  type ApprovalRequester,
  type Methods,
} from "@/cli/protocol";
import { CliServer } from "@/services/cliServer/CliServer";
import globals from "@/common/globals";
import { CliRendererClient } from "@/services/cliServer/CliRendererClient";
import { listSchemas } from "@/services/cliServer/methods/listSchemas";
import { requestAccess } from "@/services/cliServer/methods/requestAccess";
import type { CliRequestContext } from "@/services/cliServer/types";
import { newState, state, State } from "@/handlers/handlerState";

let asked: ApprovalRequester[];
let hold: Promise<void> | null;
let approve: () => void;
const renderers = new Map<string, RpcServer<RendererMethods>>();

function disableAutoApprove(): void {
  const approval = Promise.withResolvers<void>();
  hold = approval.promise;
  approve = approval.resolve;
}

function openConnection(id: string, name: string): State {
  newState(id);
  const connectionState = state(id);
  connectionState.connection = {
    connectionType: "sqlite",
    listSchemas: async () => ["main"],
  } as any;
  connectionState.usedConfig = { name, readOnlyMode: false } as any;
  connectionState.port = { postMessage: vi.fn() } as any;
  const channel = new MessageChannel();
  const renderer = new RpcServer<RendererMethods>(channel.port1);
  renderer.addMethod("cli/requestAccess", async (request) => {
    asked.push(request);
    if (hold) {
      await hold;
    }
    return { ...globals.cli.readOnlyAccess, executeQueryInformation: "deny" };
  });
  renderers.set(id, renderer);
  connectionState.rendererClient = new CliRendererClient(
    channel.port2,
    connectionState,
  );
  return connectionState;
}

const context: CliRequestContext = {
  signal: new AbortController().signal,
  request: { jsonrpc: "2.0", id: "1", method: "requestAccess", params: {} },
  startedAt: 0,
  log: console,
};

describe("CliServer", () => {
  let serverPort: MessagePort;
  let clientPort: MessagePort;
  let clientA: RpcClient<Methods>;
  let clientB: RpcClient;

  beforeEach(() => {
    const channel = new MessageChannel();
    serverPort = channel.port1;
    clientPort = channel.port2;
    clientA = new RpcClient(clientPort);
    clientB = new RpcClient(clientPort);
  });

  afterEach(() => {
    serverPort.close();
    clientPort.close();
  });

  describe("while the CLI is disabled", () => {
    let server: CliServer;

    beforeEach(() => {
      server = new CliServer({
        bksConfig: { cliSystem: { disabled: true } },
        port: serverPort,
      });
      server.initialize();
    });

    it("refuses calls without running them", async () => {
      const mockFunc = vi.fn();
      server.addMethod("test", mockFunc);

      const testClient = new RpcClient(clientPort);
      await expect(testClient.request("test")).rejects.toMatchObject({
        data: { code: "CLI_DISABLED" },
      });
      expect(mockFunc).not.toHaveBeenCalled();
    });
  });

  describe("tokens", () => {
    let server: CliServer;
    let connection: State;

    beforeEach(() => {
      asked = [];
      hold = null;
      connection = openConnection("sid-test", "Test");
      server = new CliServer({
        bksConfig: { cliSystem: { disabled: false } },
        port: serverPort,
      });
      server.initialize();
      server.addMethod(
        "whoami",
        (_args: unknown, context: CliRequestContext) => context.client?.name,
      );
    });

    afterEach(() => {
      connection.connection = null;
      connection.cliClients = [];
    });

    it("makes a token once approved and passes its client name along", async () => {
      const { token } = await clientA.request("requestAccess", {
        clientName: "Foobar",
      });
      expect(token).toMatch(/^bks_/);
      await expect(clientB.request("whoami", { token })).resolves.toBe(
        "Foobar",
      );
    });

    it("returns the approved access with the token", async () => {
      const result = await clientA.request("requestAccess", {});

      expect(result).toStrictEqual({
        token: expect.stringMatching(/^bks_/),
        ...globals.cli.readOnlyAccess,
        executeQueryInformation: "deny",
      });
    });

    it("rejects a param the method doesn't know", async () => {
      const { token } = await clientA.request("requestAccess", {});
      await expect(
        clientB.request("listSchemas", { token, bogus: 1 }),
      ).rejects.toThrow("bogus");
    });

    it("rejects a token it didn't make", async () => {
      await expect(
        clientB.request("whoami", { token: "bks_mine" }),
      ).rejects.toMatchObject({
        data: { code: "INVALID_TOKEN" },
      });
    });

    it("keeps no token when approval is denied", async () => {
      renderers
        .get("sid-test")
        .addMethod("cli/requestAccess", async (request) => {
          asked.push(request);
          throw Object.assign(new Error("Denied"), { code: "APPROVAL_DENIED" });
        });

      await expect(clientA.request("requestAccess", {})).rejects.toMatchObject({
        data: { code: "APPROVAL_DENIED" },
      });
      await expect(
        clientB.request("whoami", { token: asked[0].token }),
      ).rejects.toMatchObject({
        data: { code: "INVALID_TOKEN" },
      });
    });

    it("forgets a revoked token", async () => {
      const result = await clientA.request("requestAccess", {});

      await clientA.request("revokeToken", { token: result.token });

      await expect(
        clientB.request("whoami", { token: result.token }),
      ).rejects.toMatchObject({
        data: { code: "INVALID_TOKEN" },
      });
    });

    it("refuses to revoke a token it didn't make", async () => {
      const request = clientA.request("revokeToken", { token: "bks_mine" });
      await expect(request).rejects.toMatchObject({ data: { code: "INVALID_TOKEN" } });
    });
  });

  describe("approvals", () => {
    let server: CliServer;
    let dev: State;
    let prod: State;
    let context: CliRequestContext;

    beforeEach(() => {
      asked = [];
      hold = null;
      dev = openConnection("sid-dev", "Dev");
      prod = openConnection("sid-prod", "Prod");
      server = new CliServer({
        bksConfig: { cliSystem: { disabled: false } },
        port: { on: vi.fn(), off: vi.fn(), postMessage: vi.fn() },
      });
      context = {
        signal: new AbortController().signal,
        request: { jsonrpc: "2.0", id: "1", method: "requestAccess", params: {} },
        startedAt: 0,
        log: console,
      };
      server["provideDependencies"](context);
    });

    afterEach(() => {
      dev.connection = null;
      prod.connection = null;
    });

    describe("requestAccess", () => {
      it("grants the token on the approved connection only", async () => {
        const { token } = await requestAccess(
          { connection: "Dev" },
          context,
        );

        const { schemas } = await listSchemas(
          { token },
          {
            ...context,
            client: dev.cliClients[0],
            state: dev,
          },
        );

        expect(schemas).toEqual(["main"]);
        expect(prod.cliClients).toEqual([]);
        expect(asked).toHaveLength(1);
      });

      it("keeps two tokens apart", async () => {
        const a = await requestAccess({ connection: "Dev" }, context);
        const b = await requestAccess({ connection: "Dev" }, context);
        expect(a.token).not.toBe(b.token);
        expect(dev.cliClients).toHaveLength(2);
      });

      it("turns away other tokens while a dialog is open", async () => {
        disableAutoApprove();

        const first = requestAccess({ connection: "Dev" }, context);
        await vi.waitFor(() => expect(asked).toHaveLength(1));
        await expect(
          requestAccess({ connection: "Dev" }, context),
        ).rejects.toMatchObject({ data: { code: "APPROVAL_PENDING" } });

        approve();
        await first;

        expect(asked).toHaveLength(1);
      });

      it("ends a waiting request when its connection closes", async () => {
        disableAutoApprove();

        const waiting = requestAccess({ connection: "Dev" }, context);
        await vi.waitFor(() => expect(asked).toHaveLength(1));
        dev.cliRequestsAbort.abort();

        await expect(waiting).rejects.toMatchObject({
          data: { code: "CONNECTION_CLOSED" },
        });
        expect(server.pendingClients.has("sid-dev")).toBe(false);
      });

      it("uses the client name sent with the request", async () => {
        await requestAccess(
          { connection: "Dev", clientName: "Nightly report" },
          context,
        );

        expect(asked[0].clientName).toBe("Nightly report");
        expect(dev.cliClients[0].name).toBe("Nightly report");
      });
    });

    describe("revokeCliClient", () => {
      it("removes its approval and tells the connection's window", async () => {
        const result = await requestAccess(
          { connection: "Dev" },
          context,
        );

        const notify = vi.spyOn(dev.rendererClient, "notify");

        dev.revokeCliClient(result.token);

        expect(dev.cliClients).toEqual([]);
        expect(notify).toHaveBeenCalledWith("cli/setClients", []);
      });
    });
  });

  describe("MCP", () => {
    const socketPath =
      process.platform === "win32"
        ? `\\\\.\\pipe\\bks-mcp-${process.pid}`
        : path.join(os.tmpdir(), `bks-mcp-${process.pid}.sock`);
    let socket: SocketServerPort;
    let connection: State;
    let client: Client;
    let server: CliServer;
    let auditLog: { event: string; method: string }[];

    async function createClient(options?: ClientOptions): Promise<Client> {
      const client = new Client({ name: "test-agent", version: "1" }, options);
      const socket = net.createConnection(socketPath);
      client.onclose = () => socket.destroy();
      await client.connect(new StdioServerTransport(socket, socket));
      return client;
    }

    function text(result: CallToolResult): string {
      return result.content
        .map((block) => (block.type === "text" ? block.text : ""))
        .join("\n");
    }

    beforeEach(async () => {
      asked = [];
      hold = null;
      auditLog = [];
      connection = openConnection("sid-mcp", "Dev");
      // @ts-expect-error
      connection.connection = {
        ...connection.connection,
        dialect: "sqlite",
        listTables: async () => [{ name: "users", entityType: "table" }],
        async query() {
          return {
            execute: async () => [{ rows: [{ email: "a@example.com" }] }],
            cancel: Promise.resolve,
          };
        },
      };
      socket = new SocketServerPort({ socketPath });
      await socket.start();
      server = new CliServer({
        bksConfig: { cliSystem: { disabled: false } },
        port: socket,
        logger: { info: (entry: any) => auditLog.push(entry) } as any,
        mcp: {
          serverInfo: { name: "beekeeper-studio", version: "1.2.3" },
          sizeLimit: 1024 * 1024,
        },
      });
      server.initialize();
      client = await createClient();
    });

    afterEach(async () => {
      await socket.stop();
      connection.connection = null;
      connection.cliClients = [];
    });

    it("lists the tools", async () => {
      expect(
        (await client.listTools()).tools.map((tool) => tool.name),
      ).toStrictEqual([
        "list_open_connections",
        "list_schemas",
        "list_tables",
        "list_views",
        "list_materialized_views",
        "list_routines",
        "list_table_columns",
        "get_table_keys",
        "list_table_indexes",
        "list_table_triggers",
        "execute_query",
        "open_tab",
        "switch_tab",
        "list_tabs",
        "get_tab",
        "open_table_tab",
        "open_table_structure_tab",
        "open_saved_query_tab",
        "update_tab",
        "run_query_tab",
        "close_tab",
        "get_query_tab_result",
        "get_table_tab_data",
        "list_saved_queries",
        "get_saved_query",
        "create_saved_query",
        "update_saved_query",
        "delete_saved_query",
        "request_access",
        "revoke_access",
      ]);
    });

    it("runs a query once the user approves, and records the call in the audit log", async () => {
      await client.callTool({ name: "request_access" });
      const result = await client.callTool({
        name: "execute_query",
        arguments: { sql: "select * from users order by id" },
      });

      expect(result.isError).toBeFalsy();
      expect(text(result)).toContain("a@example.com");

      const methods = auditLog
        .filter((entry) => entry?.event === "started")
        .map((entry) => entry.method);

      expect(methods).toContain("executeQuery");
      expect(methods).not.toContain("tools/call");
      expect(methods).not.toContain("initialize");
    });

    it("returns at most max_rows rows of a query", async () => {
      connection.connection.query = async () => ({
        execute: async () => [{ rows: [{ n: 1 }, { n: 2 }, { n: 3 }] }],
        cancel: Promise.resolve,
      });
      await client.callTool({ name: "request_access" });

      const result = await client.callTool({
        name: "execute_query",
        arguments: { sql: "select n from numbers", max_rows: 2 },
      });

      expect(JSON.parse(text(result)).results[0]).toMatchObject({
        rows: [[1], [2]],
        truncated: true,
      });
    });

    it("only asks for access through request_access, and not again once approved", async () => {
      const refused = await client.callTool({ name: "list_tables" });
      expect(text(refused)).toContain("NOT_APPROVED");
      expect(asked).toHaveLength(0);

      await client.callTool({ name: "request_access" });
      await client.callTool({ name: "request_access" });
      expect(asked).toHaveLength(1);

      const allowed = await client.callTool({ name: "list_tables" });
      expect(text(allowed)).toContain("users");
    });

    it("tells the client what the user allowed, and repeats it when asked again", async () => {
      const approved = JSON.parse(
        text(await client.callTool({ name: "request_access" })),
      );

      expect(approved).toStrictEqual({
        connection: {
          id: "sid-mcp",
          name: "Dev",
          connectionType: "sqlite",
          readOnlyMode: false,
        },
        preset: "custom",
        tools: {
          allowed: [
            "list_schemas",
            "list_tables",
            "list_views",
            "list_materialized_views",
            "list_routines",
            "list_table_columns",
            "get_table_keys",
            "list_table_indexes",
            "list_table_triggers",
            "execute_query",
          ],
          denied: [
            "open_tab",
            "switch_tab",
            "list_tabs",
            "get_tab",
            "open_table_tab",
            "open_table_structure_tab",
            "open_saved_query_tab",
            "update_tab",
            "run_query_tab",
            "close_tab",
            "get_query_tab_result",
            "get_table_tab_data",
            "list_saved_queries",
            "get_saved_query",
            "create_saved_query",
            "update_saved_query",
            "delete_saved_query",
          ],
        },
        statementTypes: {
          allowed: ["LISTING"],
          alwaysAsk: [],
          denied: ["INFORMATION", "MODIFICATION", "ANON_BLOCK", "UNKNOWN"],
        },
      });

      const again = JSON.parse(
        text(await client.callTool({ name: "request_access" })),
      );
      expect(again).toStrictEqual(approved);
      expect(asked).toHaveLength(1);
      const logged = auditLog.filter(
        (entry) => entry.method === "requestAccess" && entry.event === "ended",
      );
      expect(logged).toMatchObject([
        { result: { preset: "custom" } },
        { result: { preset: "custom" } },
      ]);
    });

    it("names the preset the access matches, and the statement types that wait for the user", async () => {
      renderers
        .get("sid-mcp")
        .addMethod("cli/requestAccess", async () => globals.cli.schemaOnlyAccess);
      const schemaOnly = JSON.parse(
        text(await client.callTool({ name: "request_access" })),
      );
      expect(schemaOnly.preset).toBe("schema-only");
      expect(schemaOnly.tools.allowed).toEqual(
        expect.arrayContaining(["open_tab", "update_tab", "list_tabs", "get_tab"]),
      );
      expect(schemaOnly.tools.denied).toEqual(
        expect.arrayContaining(["run_query_tab", "open_table_tab"]),
      );
      expect(schemaOnly.statementTypes).toEqual({
        allowed: ["INFORMATION"],
        alwaysAsk: [],
        denied: ["LISTING", "MODIFICATION", "ANON_BLOCK", "UNKNOWN"],
      });

      const other = await createClient();
      renderers.get("sid-mcp").addMethod("cli/requestAccess", async () => ({
        ...globals.cli.fullAccess,
        executeQueryModification: "always-ask",
      }));
      const asking = JSON.parse(
        text(await other.callTool({ name: "request_access" })),
      );
      expect(asking.preset).toBe("custom");
      expect(asking.tools.denied).toEqual([]);
      expect(asking.statementTypes).toEqual({
        allowed: ["LISTING", "INFORMATION", "ANON_BLOCK", "UNKNOWN"],
        alwaysAsk: ["MODIFICATION"],
        denied: [],
      });
    });

    it("never promises writes on a read only connection", async () => {
      connection.usedConfig.readOnlyMode = true;
      renderers
        .get("sid-mcp")
        .addMethod("cli/requestAccess", async () => globals.cli.fullAccess);
      const approved = JSON.parse(
        text(await client.callTool({ name: "request_access" })),
      );
      expect(approved.connection.readOnlyMode).toBe(true);
      expect(approved.preset).toBe("custom");
      expect(approved.statementTypes).toEqual({
        allowed: ["LISTING", "INFORMATION"],
        alwaysAsk: [],
        denied: ["MODIFICATION", "ANON_BLOCK", "UNKNOWN"],
      });
    });

    it("doesn't run what the user didn't permit", async () => {
      await client.callTool({ name: "request_access" });
      connection.cliClients[0].access.listTables = "deny";
      const listTables = vi.spyOn(connection.connection, "listTables");

      const result = await client.callTool({ name: "list_tables" });

      expect(text(result)).toContain("NOT_PERMITTED");
      expect(listTables).not.toHaveBeenCalled();
    });

    it("doesn't let one client use access approved for another", async () => {
      const other = await createClient();
      await client.callTool({ name: "request_access" });
      const refused = await other.callTool({ name: "list_tables" });
      expect(text(refused)).toContain("NOT_APPROVED");

      await other.callTool({ name: "request_access" });
      expect(connection.cliClients).toHaveLength(2);

      await other.close();
      await vi.waitFor(() => expect(connection.cliClients).toHaveLength(1));
      const allowed = await client.callTool({ name: "list_tables" });
      expect(text(allowed)).toContain("users");
    });

    it("can give up its access, and needs request_access to get it back", async () => {
      await client.callTool({ name: "request_access" });
      expect(connection.cliClients).toHaveLength(1);

      await client.callTool({ name: "revoke_access" });
      expect(connection.cliClients).toHaveLength(0);

      const refused = await client.callTool({ name: "list_tables" });
      expect(text(refused)).toContain("NOT_APPROVED");
      expect(asked).toHaveLength(1);

      await client.callTool({ name: "request_access" });
      const allowed = await client.callTool({ name: "list_tables" });
      expect(text(allowed)).toContain("users");
      expect(asked).toHaveLength(2);
    });

    it("revokes a connection's token when its socket closes", async () => {
      await client.callTool({ name: "request_access" });
      expect(connection.cliClients).toHaveLength(1);
      await client.close();
      await vi.waitFor(() => expect(connection.cliClients).toHaveLength(0));
    });

    it("keeps two connections' sessions apart despite their reused request ids", async () => {
      const a = await createClient();
      const b = await createClient();
      await b.callTool({ name: "request_access" });
      const [ra, rb] = await Promise.all([
        a.callTool({ name: "list_open_connections" }),
        b.callTool({ name: "list_open_connections" }),
      ]);
      expect(text(ra)).toContain("Dev");
      expect(text(rb)).toContain("Dev");

      const [connections, tables] = await Promise.all([
        a.callTool({ name: "list_open_connections" }),
        b.callTool({ name: "list_tables" }),
      ]);
      expect(text(connections)).toContain("Dev");
      expect(text(tables)).toContain("users");
    });

    it("shows the client name when using the 2026-07-28 protocol", async () => {
      const modernClient = await createClient({
        versionNegotiation: { mode: { pin: "2026-07-28" } },
      });
      const result = await modernClient.callTool({ name: "request_access" });
      expect(JSON.parse(text(result)).preset).toBe("custom");
      expect(asked[0].clientName).toBe("test-agent");
    });

    it("withdraws the approval request when the client disconnects", async () => {
      disableAutoApprove();

      const call = client.callTool({ name: "request_access" });
      call.catch(() => {});
      await vi.waitFor(() => expect(asked).toHaveLength(1));
      expect(server.pendingClients.has("sid-mcp")).toBe(true);

      await client.close();
      await vi.waitFor(() =>
        expect(server.pendingClients.has("sid-mcp")).toBe(false),
      );
    });

    it("hangs up on a message over the size limit", async () => {
      const sql = "x".repeat(2 * 1024 * 1024);
      await expect(
        client.callTool({ name: "execute_query", arguments: { sql } }),
      ).rejects.toThrow("Connection closed");
    });
  });
});
