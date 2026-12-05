// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type {
  Access,
  ApprovalRequester,
  CallContext,
} from "@beekeeperstudio/rpc";
import { UtilityApi } from "@/services/UtilityApi";
import { newState, state, State } from "@/handlers/handlerState";

const APPROVED: Access = {
  entitiesRead: "allow",
  columnsRead: "allow",
  relationsRead: "allow",
  queriesRun: {
    listing: "allow",
    information: "deny",
    modification: "deny",
    anonBlock: "deny",
    unknown: "deny",
  },
  savedQueriesRead: "deny",
  savedQueriesWrite: "deny",
  openTabs: "deny",
};

/** Every approval dialog shown, and a promise the fake user waits on before answering APPROVED. */
let asked: ApprovalRequester[];
let hold: Promise<void> | null;

function contextFor(clientId: string): CallContext {
  return {
    signal: new AbortController().signal,
    request: { name: "test", args: {} },
    clientId,
  };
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
  connectionState.rendererClient = {
    request: async (_name: string, request: ApprovalRequester) => {
      asked.push(request);
      if (hold) {
        await hold;
      }
      return APPROVED;
    },
  } as any;
  return connectionState;
}

async function errorOf(promise: Promise<unknown>): Promise<any> {
  return promise.then(() => null, (error) => error);
}

let api: UtilityApi;
let dev: State;
let prod: State;

beforeEach(() => {
  asked = [];
  hold = null;
  dev = openConnection("sid-dev", "Dev");
  prod = openConnection("sid-prod", "Prod");
  api = new UtilityApi();
});

afterEach(() => {
  dev.connection = null;
  prod.connection = null;
});

describe("requestApproval", () => {
  it("asks once per client id and connection", async () => {
    const first = await api.requestApproval(
      { connection: "Dev" },
      contextFor("100"),
    );
    expect(first).toEqual({ access: APPROVED });

    const again = await api.requestApproval(
      { connection: "Dev" },
      contextFor("100"),
    );
    expect(again).toEqual({ access: APPROVED });
    expect(asked).toHaveLength(1);
  });

  it("lets the id reach data commands on the approved connection only", async () => {
    await api.requestApproval({ connection: "Dev" }, contextFor("100"));

    await expect(
      api.getSchemas({ connection: "Dev" }, contextFor("100")),
    ).resolves.toEqual({ schemas: ["main"] });
    const error = await errorOf(
      api.getSchemas({ connection: "Prod" }, contextFor("100")),
    );
    expect(error.code).toBe("NOT_APPROVED");
  });

  it("keeps two clients with the same name apart by id", async () => {
    await api.requestApproval({ connection: "Dev" }, contextFor("100"));

    const error = await errorOf(
      api.getSchemas({ connection: "Dev" }, contextFor("200")),
    );
    expect(error.code).toBe("NOT_APPROVED");
    await api.requestApproval({ connection: "Dev" }, contextFor("200"));
    expect(dev.cliClients.size).toBe(2);
  });

  it("turns away other requests while a dialog is open", async () => {
    const released = Promise.withResolvers<void>();
    hold = released.promise;

    const first = api.requestApproval({ connection: "Dev" }, contextFor("100"));
    await vi.waitFor(() => expect(asked).toHaveLength(1));
    for (const id of ["100", "200"]) {
      await expect(
        api.requestApproval({ connection: "Dev" }, contextFor(id)),
      ).rejects.toMatchObject({ code: "APPROVAL_PENDING" });
    }
    released.resolve();
    await first;

    expect(asked).toHaveLength(1);
  });

  it("keeps the name sent with request-approval", async () => {
    await api.requestApproval(
      { connection: "Dev", clientName: "Nightly report" },
      contextFor("100"),
    );

    expect(asked[0].clientName).toBe("Nightly report");

    expect(dev.cliClients.get("100").name).toBe("Nightly report");
  });
});

describe("revokeClient", () => {
  it("removes its approvals on every connection", async () => {
    await api.requestApproval({ connection: "Dev" }, contextFor("100"));
    await api.requestApproval({ connection: "Prod" }, contextFor("100"));

    api.revokeClient("100");

    expect(dev.cliClients.size).toBe(0);
    expect(prod.cliClients.size).toBe(0);
    expect(prod.port.postMessage).toHaveBeenLastCalledWith({
      type: "cli/grantsChanged",
      input: {},
    });
  });
});
