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
  queryTypes: ["SELECT"],
  savedQueriesRead: false,
  savedQueriesWrite: false,
  openTabs: false,
};

/** Answers every dialog with APPROVED, once `hold` settles when it is set. */
class TestUtilityApi extends UtilityApi {
  readonly asked: ApprovalRequester[] = [];
  hold: Promise<void> | null = null;

  protected async askRendererForAccess(
    _connectionState: State,
    request: ApprovalRequester,
  ): Promise<Access | null> {
    this.asked.push(request);
    if (this.hold) {
      await this.hold;
    }
    return APPROVED;
  }
}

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
  return connectionState;
}

async function errorOf(promise: Promise<unknown>): Promise<any> {
  return promise.then(() => null, (error) => error);
}

let api: TestUtilityApi;
let dev: State;
let prod: State;

beforeEach(() => {
  dev = openConnection("sid-dev", "Dev");
  prod = openConnection("sid-prod", "Prod");
  api = new TestUtilityApi();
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
    expect(first).toEqual({ newlyApproved: true, access: APPROVED });

    const again = await api.requestApproval(
      { connection: "Dev" },
      contextFor("100"),
    );
    expect(again).toEqual({ newlyApproved: false, access: APPROVED });
    expect(api.asked).toHaveLength(1);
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

  it("shares one dialog between concurrent requests from one id", async () => {
    const released = Promise.withResolvers<void>();
    api.hold = released.promise;

    const a = api.requestApproval({ connection: "Dev" }, contextFor("100"));
    const b = api.requestApproval({ connection: "Dev" }, contextFor("100"));
    const c = api.requestApproval({ connection: "Dev" }, contextFor("200"));
    await vi.waitFor(() => expect(api.asked).toHaveLength(2));
    released.resolve();
    await Promise.all([a, b, c]);

    expect(api.asked).toHaveLength(2);
  });

  it("keeps the name sent with request-approval", async () => {
    await api.requestApproval(
      { connection: "Dev", clientName: "Nightly report" },
      contextFor("100"),
    );

    expect(api.asked[0].clientName).toBe("Nightly report");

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
