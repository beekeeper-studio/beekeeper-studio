// @vitest-environment node
import {
  describe,
  it,
  expect,
  vi,
  beforeEach,
  afterEach,
  type MockInstance,
} from "vitest";
import { RpcClient } from "@beekeeperstudio/rpc/internal";
import {
  CliError,
  type Access,
  type ApprovalRequester,
  type Methods,
} from "@beekeeperstudio/rpc";
import { CliServer } from "@/services/cliServer/CliServer";
import type { CliRequestContext } from "@/services/cliServer/types";
import { newState, state, State } from "@/handlers/handlerState";

let asked: ApprovalRequester[];
let hold: Promise<void> | null;

function openConnection(id: string, name: string): State {
  newState(id);
  const connectionState = state(id);
  connectionState.connection = {
    connectionType: "sqlite",
    listSchemas: async () => ["main"],
  } as any;
  connectionState.usedConfig = { name, readOnlyMode: false } as any;
  connectionState.port = { postMessage: vi.fn() } as any;
  connectionState.rendererClient = {
    request: async (
      _name: string,
      request: ApprovalRequester,
      options?: { signal?: AbortSignal },
    ) => {
      asked.push(request);
      if (hold) {
        await new Promise<void>((resolve, reject) => {
          hold.then(resolve);
          options?.signal?.addEventListener("abort", () =>
            reject(new Error("aborted")),
          );
        });
      }
      return {
        entitiesRead: "allow",
        columnsRead: "allow",
        relationsRead: "allow",
        listingQueriesRun: "allow",
        informationQueriesRun: "deny",
        modificationQueriesRun: "deny",
        anonBlockQueriesRun: "deny",
        unknownQueriesRun: "deny",
        savedQueriesRead: "deny",
        savedQueriesWrite: "deny",
        openTabs: "deny",
      } as Access;
    },
  } as any;
  return connectionState;
}

const context: CliRequestContext = {
  signal: new AbortController().signal,
  request: { id: "1", name: "requestAccess", args: {} },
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
      server.register("test", mockFunc);

      const testClient = new RpcClient(clientPort);
      await expect(testClient.request("test")).rejects.toMatchObject({
        code: "CLI_DISABLED",
      });
      expect(mockFunc).not.toHaveBeenCalled();
    });
  });

  describe("tokens", () => {
    let server: CliServer;
    let approveToken: MockInstance;

    beforeEach(() => {
      server = new CliServer({
        bksConfig: { cliSystem: { disabled: false } },
        port: serverPort,
      });
      server.initialize();
      server.register(
        "whoami",
        (_args: unknown, context: CliRequestContext) =>
          context.tokenInfo?.clientName,
      );
      approveToken = vi
        .spyOn(server as any, "approveToken")
        .mockResolvedValue("sid-test");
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

    it("rejects a token it didn't make", async () => {
      await expect(
        clientB.request("whoami", { token: "bks_mine" }),
      ).rejects.toMatchObject({
        code: "INVALID_TOKEN",
      });
    });

    it("keeps no token when approval is denied", async () => {
      const tokens: string[] = [];
      approveToken.mockImplementation(
        async (_params: unknown, context: CliRequestContext) => {
          tokens.push(context.tokenInfo.token);
          throw new CliError("APPROVAL_DENIED", "Denied.");
        },
      );

      await expect(clientA.request("requestAccess", {})).rejects.toMatchObject({
        code: "APPROVAL_DENIED",
      });
      await expect(
        clientB.request("whoami", { token: tokens[0] }),
      ).rejects.toMatchObject({
        code: "INVALID_TOKEN",
      });
    });

    it("forgets a revoked token", async () => {
      const result = await clientA.request("requestAccess", {});

      await clientA.request("revokeToken", { token: result.token });

      await expect(
        clientB.request("whoami", { token: result.token }),
      ).rejects.toMatchObject({
        code: "INVALID_TOKEN",
      });
    });

    it("refuses to revoke a token it didn't make", async () => {
      const request = clientA.request("revokeToken", { token: "bks_mine" });
      await expect(request).rejects.toMatchObject({ code: "INVALID_TOKEN" });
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
        const { token } = await server.requestAccess(
          { connection: "Dev" },
          context,
        );

        const { schemas } = await server.getSchemas(
          { token },
          {
            ...context,
            tokenInfo: {
              token,
              clientName: "",
              connectionId: "sid-dev",
            },
          },
        );

        expect(schemas).toEqual(["main"]);
        expect(prod.approvedCliClients).toEqual([]);
        expect(asked).toHaveLength(1);
      });

      it("keeps two tokens apart", async () => {
        const a = await server.requestAccess({ connection: "Dev" }, context);
        const b = await server.requestAccess({ connection: "Dev" }, context);
        expect(a.token).not.toBe(b.token);
        expect(dev.approvedCliClients).toHaveLength(2);
      });

      it("turns away other tokens while a dialog is open", async () => {
        const released = Promise.withResolvers<void>();
        hold = released.promise;

        const first = server.requestAccess({ connection: "Dev" }, context);
        await vi.waitFor(() => expect(asked).toHaveLength(1));
        await expect(
          server.requestAccess({ connection: "Dev" }, context),
        ).rejects.toMatchObject({ code: "APPROVAL_PENDING" });
        released.resolve();
        await first;

        expect(asked).toHaveLength(1);
      });

      it("ends a waiting request when its connection closes", async () => {
        hold = new Promise(() => undefined);

        const waiting = server.requestAccess({ connection: "Dev" }, context);
        await vi.waitFor(() => expect(asked).toHaveLength(1));
        dev.cliRequestsAbort.abort();

        await expect(waiting).rejects.toMatchObject({
          code: "CONNECTION_CLOSED",
        });
        expect(server.pendingClients.has("sid-dev")).toBe(false);
      });

      it("uses the client name sent with the request", async () => {
        await server.requestAccess(
          { connection: "Dev", clientName: "Nightly report" },
          context,
        );

        expect(asked[0].clientName).toBe("Nightly report");
        expect(dev.approvedCliClients[0].name).toBe("Nightly report");
      });
    });

    describe("revokeClient", () => {
      it("removes its approval and tells the connection's window", async () => {
        const result = await server.requestAccess(
          { connection: "Dev" },
          context,
        );

        server.revokeClient(result.token);

        expect(dev.approvedCliClients).toEqual([]);
        expect(dev.port.postMessage).toHaveBeenLastCalledWith({
          type: "cli/grantsChanged",
          input: {},
        });
      });
    });
  });
});
