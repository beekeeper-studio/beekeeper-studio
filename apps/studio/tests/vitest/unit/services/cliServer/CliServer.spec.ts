// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { RendererMethods } from "@/lib/utility/RendererMethods";
import { RpcClient, RpcServer } from "@beekeeperstudio/rpc";
import {
  type Access,
  type ApprovalRequester,
  type Methods,
} from "@beekeeperstudio/client";
import { CliServer } from "@/services/cliServer/CliServer";
import { CliRendererClient } from "@/services/cliServer/CliRendererClient";
import { listSchemas } from "@/services/cliServer/methods/listSchemas";
import type { CliRequestContext } from "@/services/cliServer/types";
import { newState, state, State } from "@/handlers/handlerState";

let asked: ApprovalRequester[];
let hold: Promise<void> | null;
const renderers = new Map<string, RpcServer<RendererMethods>>();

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
    return {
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
      listSavedQueries: "deny",
      getSavedQuery: "deny",
      createSavedQuery: "deny",
      updateSavedQuery: "deny",
      deleteSavedQuery: "deny",
      openTab: "deny",
      switchTab: "deny",
      listTabs: "deny",
      getTab: "deny",
      openTableTab: "deny",
      openTableStructureTab: "deny",
      openSavedQueryTab: "deny",
      updateTab: "deny",
      closeTab: "deny",
      getQueryTabResult: "deny",
      getTableTabData: "deny",
    } as Access;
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
      expect(result).toMatchObject({
        listTables: "allow",
        executeQueryListing: "allow",
        executeQueryModification: "deny",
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

    beforeEach(() => {
      asked = [];
      hold = null;
      dev = openConnection("sid-dev", "Dev");
      prod = openConnection("sid-prod", "Prod");
      server = new CliServer({
        bksConfig: { cliSystem: { disabled: false } },
        port: { on: vi.fn(), off: vi.fn(), postMessage: vi.fn() },
      });
    });

    afterEach(() => {
      dev.connection = null;
      prod.connection = null;
    });

    describe("requestAccess", () => {
      it("grants the token on the approved connection only", async () => {
        const { token } = await server["requestAccess"](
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
        const a = await server["requestAccess"]({ connection: "Dev" }, context);
        const b = await server["requestAccess"]({ connection: "Dev" }, context);
        expect(a.token).not.toBe(b.token);
        expect(dev.cliClients).toHaveLength(2);
      });

      it("turns away other tokens while a dialog is open", async () => {
        const released = Promise.withResolvers<void>();
        hold = released.promise;

        const first = server["requestAccess"]({ connection: "Dev" }, context);
        await vi.waitFor(() => expect(asked).toHaveLength(1));
        await expect(
          server["requestAccess"]({ connection: "Dev" }, context),
        ).rejects.toMatchObject({ data: { code: "APPROVAL_PENDING" } });
        released.resolve();
        await first;

        expect(asked).toHaveLength(1);
      });

      it("ends a waiting request when its connection closes", async () => {
        hold = new Promise(() => undefined);

        const waiting = server["requestAccess"]({ connection: "Dev" }, context);
        await vi.waitFor(() => expect(asked).toHaveLength(1));
        dev.cliRequestsAbort.abort();

        await expect(waiting).rejects.toMatchObject({
          data: { code: "CONNECTION_CLOSED" },
        });
        expect(server.pendingClients.has("sid-dev")).toBe(false);
      });

      it("uses the client name sent with the request", async () => {
        await server["requestAccess"](
          { connection: "Dev", clientName: "Nightly report" },
          context,
        );

        expect(asked[0].clientName).toBe("Nightly report");
        expect(dev.cliClients[0].name).toBe("Nightly report");
      });
    });

    describe("revokeClient", () => {
      it("removes its approval and tells the connection's window", async () => {
        const result = await server["requestAccess"](
          { connection: "Dev" },
          context,
        );

        const notify = vi.spyOn(dev.rendererClient, "notify");

        server.revokeClient(result.token);

        expect(dev.cliClients).toEqual([]);
        expect(notify).toHaveBeenCalledWith("cli/clientsChanged", []);
      });
    });
  });
});
