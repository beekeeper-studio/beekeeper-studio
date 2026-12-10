import crypto from "crypto";
import {
  JSONRPC,
  type JSONRPCRequest,
  type JSONRPCResponse,
} from "json-rpc-2.0";
import {
  CancelError,
  CliError,
  isCliError,
  isErrorResponse,
  type MethodName,
  type Methods,
  type OpenConnection,
} from "@beekeeperstudio/rpc";
import { fromErrorObject } from "@beekeeperstudio/rpc/internal";
import { mcpError } from "./errors";

/**
 * How long a tool call waits for the user to answer an approval request
 * before it returns. Kept under the 60 second request timeout that many MCP
 * clients use; the request itself stays open in the app until it is answered.
 */
export const DEFAULT_APPROVAL_WAIT_MS = 30_000;

/** The app stopped accepting the token: the user revoked it, or the connection closed or reconnected. */
const ENDED_CODES: ReadonlySet<string> = new Set([
  "INVALID_TOKEN",
  "NOT_APPROVED",
  "CONNECTION_CLOSED",
]);

/** What the session needs from the app. CliServer is one. */
export interface McpMethodRunner {
  /**
   * Answers a request as if it had arrived on the socket: the receive hooks,
   * the token and permission checks, the audit log, then the method.
   */
  handleRequest(
    request: JSONRPCRequest,
    options?: { signal?: AbortSignal },
  ): Promise<JSONRPCResponse>;
  /** Removes the client's approval on every connection. */
  revokeClient(token: string): void;
}

type Params<K extends MethodName> = Parameters<Methods[K]>[0];
type Result<K extends MethodName> = ReturnType<Methods[K]>;

/** The methods that act on one connection, with the token of a client approved on it. */
export type ConnectionMethod = Exclude<
  MethodName,
  "listOpenConnections" | "requestAccess" | "revokeToken"
>;

export interface Grant {
  token: string;
  connection: OpenConnection;
}

export type AccessState = "approved" | "waiting" | "denied" | "ended" | "none";

export interface SessionConnection extends OpenConnection {
  /** Where this session stands with the connection. */
  access: AccessState;
}

export interface CallContext {
  /** Aborted when the MCP client cancels the tool call. */
  signal?: AbortSignal;
  /** Shown in the approval request, if the call needs one. */
  clientName: () => string;
}

export interface McpSessionOptions {
  runner: McpMethodRunner;
  /** Whether the app still holds the approval for `token`. */
  isApproved?: (token: string) => boolean;
  /** See DEFAULT_APPROVAL_WAIT_MS. */
  approvalWaitMs?: number;
}

function sleep(ms: number): { promise: Promise<"timeout">; cancel: () => void } {
  let timer: ReturnType<typeof setTimeout>;
  const promise = new Promise<"timeout">((resolve) => {
    timer = setTimeout(() => resolve("timeout"), ms);
  });
  return { promise, cancel: () => clearTimeout(timer) };
}

function aborted(signal?: AbortSignal): {
  promise: Promise<"aborted">;
  cancel: () => void;
} {
  if (!signal) {
    return { promise: new Promise(() => {}), cancel: () => {} };
  }
  let onAbort: () => void;
  const promise = new Promise<"aborted">((resolve) => {
    onAbort = () => resolve("aborted");
    if (signal.aborted) {
      onAbort();
    } else {
      signal.addEventListener("abort", onAbort, { once: true });
    }
  });
  return {
    promise,
    cancel: () => signal.removeEventListener("abort", onAbort),
  };
}

/**
 * What one MCP connection keeps between tool calls: a token for each database
 * connection the user approved, and the approval requests still waiting for
 * an answer. Every call runs through the same methods, hooks and permission
 * checks as a `bks` command. The model never sees a token.
 */
export class McpSession {
  private readonly runner: McpMethodRunner;
  private readonly isApproved: (token: string) => boolean;
  private readonly approvalWaitMs: number;

  /** Approved tokens, by connection id. */
  private readonly grants = new Map<string, Grant>();
  /** Approval requests waiting for the user, by connection id. */
  private readonly approvals = new Map<string, Promise<Grant>>();
  /**
   * Connections the user denied, or whose approval ended, by connection id.
   * Later calls don't ask again on their own; request_access does.
   */
  private readonly refusals = new Map<
    string,
    { state: "denied" | "ended"; error: CliError }
  >();
  /** Cancels the approval requests still open when the session ends. */
  private readonly lifetime = new AbortController();
  private disposed = false;

  /** The MCP client's name, from initialize's clientInfo. Shown in approval requests. */
  private clientNameValue = "MCP client";

  constructor(options: McpSessionOptions) {
    this.runner = options.runner;
    this.isApproved = options.isApproved ?? (() => true);
    this.approvalWaitMs = options.approvalWaitMs ?? DEFAULT_APPROVAL_WAIT_MS;
  }

  /** Records the client's name from initialize, so approval requests can show it. */
  setClientName(name: string | undefined): void {
    const trimmed = typeof name === "string" ? name.trim() : "";
    if (trimmed) {
      this.clientNameValue = trimmed;
    }
  }

  /** The client's name, for the approval request. */
  get clientName(): string {
    return this.clientNameValue;
  }

  /** The open connections, with where this session stands with each. */
  async connections(signal?: AbortSignal): Promise<SessionConnection[]> {
    const open = await this.listOpenConnections(signal);
    this.forgetGone(open);
    return open.map((connection) => ({
      ...connection,
      access: this.accessState(connection.id),
    }));
  }

  /**
   * Resolves the connection a tool call is for and makes sure it is approved,
   * asking the user if needed. `explicit` is for request_access, which asks
   * again after the user denied or the approval ended.
   */
  async access(
    nameOrId: string | undefined,
    context: CallContext,
    { explicit = false } = {},
  ): Promise<Grant> {
    // Calls on an approved connection don't list the connections first, so
    // the audit log shows the calls the agent made and nothing else.
    const held = this.heldGrant(nameOrId);
    if (held) {
      if (this.isApproved(held.token)) {
        return held;
      }
      const ended = this.end(held);
      if (!explicit) {
        throw ended;
      }
    }
    const open = await this.listOpenConnections(context.signal);
    this.forgetGone(open);
    const connection = this.select(open, nameOrId);
    const granted = this.grants.get(connection.id);
    if (granted) {
      return granted;
    }
    if (explicit) {
      this.refusals.delete(connection.id);
    }
    const refusal = this.refusals.get(connection.id);
    if (refusal) {
      throw refusal.error;
    }
    const approval =
      this.approvals.get(connection.id) ??
      this.requestApproval(connection, context.clientName());
    return await this.waitForApproval(approval, connection, context.signal);
  }

  /**
   * Runs `method` on the connection with this session's token, asking for
   * approval first if needed.
   */
  async run<K extends ConnectionMethod>(
    nameOrId: string | undefined,
    context: CallContext,
    method: K,
    params: Omit<Params<K>, "token">,
  ): Promise<{ value: Result<K>; connection: OpenConnection }> {
    const grant = await this.access(nameOrId, context);
    try {
      const value = await this.call(
        method,
        { ...params, token: grant.token } as Params<K>,
        context.signal,
      );
      return { value, connection: grant.connection };
    } catch (error) {
      if (isCliError(error) && ENDED_CODES.has(error.code)) {
        throw this.end(grant);
      }
      throw error;
    }
  }

  /** Cancels the approval requests still open and revokes every token, so the app lists no stale clients. */
  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.lifetime.abort();
    for (const grant of this.grants.values()) {
      this.runner.revokeClient(grant.token);
    }
    this.grants.clear();
  }

  private async call<K extends MethodName>(
    method: K,
    params: Params<K>,
    signal?: AbortSignal,
  ): Promise<Result<K>> {
    const request: JSONRPCRequest = {
      jsonrpc: JSONRPC,
      id: `mcp_${crypto.randomUUID()}`,
      method,
      params,
    };
    const response = await this.runner.handleRequest(request, { signal });
    if (isErrorResponse(response)) {
      throw fromErrorObject(response.id, response.error);
    }
    return response.result as Result<K>;
  }

  private accessState(connectionId: string): AccessState {
    if (this.grants.has(connectionId)) {
      return "approved";
    }
    if (this.approvals.has(connectionId)) {
      return "waiting";
    }
    return this.refusals.get(connectionId)?.state ?? "none";
  }

  /** The approval a call is for, when that is clear without listing the connections: the one named, or the only one. */
  private heldGrant(nameOrId: string | undefined): Grant | undefined {
    const grants = [...this.grants.values()];
    const wanted = nameOrId?.trim();
    if (!wanted) {
      return grants.length === 1 ? grants[0] : undefined;
    }
    const byId = grants.find((grant) => grant.connection.id === wanted);
    if (byId) {
      return byId;
    }
    const needle = wanted.toLowerCase();
    const byName = grants.filter(
      (grant) => grant.connection.name.toLowerCase() === needle,
    );
    return byName.length === 1 ? byName[0] : undefined;
  }

  private async listOpenConnections(
    signal?: AbortSignal,
  ): Promise<OpenConnection[]> {
    const { connections } = await this.call("listOpenConnections", {}, signal);
    return connections;
  }

  /** Drops what the session holds for connections that closed, and ends approvals the app no longer holds. */
  private forgetGone(connections: OpenConnection[]): void {
    const open = new Set(connections.map((connection) => connection.id));
    for (const [id, grant] of [...this.grants]) {
      if (!open.has(id)) {
        this.grants.delete(id);
      } else if (!this.isApproved(grant.token)) {
        this.end(grant);
      }
    }
    for (const id of [...this.refusals.keys()]) {
      if (!open.has(id)) {
        this.refusals.delete(id);
      }
    }
  }

  /** Forgets a token the app stopped accepting, so calls fail until request_access asks again. */
  private end(grant: Grant): CliError {
    const { connection } = grant;
    if (this.grants.get(connection.id)?.token === grant.token) {
      this.grants.delete(connection.id);
    }
    const error = mcpError(
      "NOT_APPROVED",
      `Access to "${connection.name}" has ended.`,
      "The user revoked it in Beekeeper Studio, or the connection was closed or reconnected. " +
        "Call `request_access` to ask again, if the user wants to.",
    );
    this.refusals.set(connection.id, { state: "ended", error });
    return error;
  }

  /** Same matching as the app: an exact id, or a name in any case. */
  private select(
    open: OpenConnection[],
    nameOrId: string | undefined,
  ): OpenConnection {
    const details = { connections: open };
    if (open.length === 0) {
      throw mcpError(
        "NO_OPEN_CONNECTIONS",
        "No database connection is open in Beekeeper Studio.",
        "Ask the user to connect to a database in Beekeeper Studio, then call the tool again.",
      );
    }
    const wanted = nameOrId?.trim();
    if (wanted) {
      const needle = wanted.toLowerCase();
      const matches = open.filter(
        (connection) =>
          connection.id === wanted || connection.name.toLowerCase() === needle,
      );
      if (matches.length === 1) {
        return matches[0];
      }
      if (matches.length === 0) {
        throw mcpError(
          "UNKNOWN_CONNECTION",
          `No open connection is named "${wanted}".`,
          "Pass `connection` with the exact name or id of one of the open connections below.",
          details,
        );
      }
      throw mcpError(
        "AMBIGUOUS_CONNECTION",
        `${matches.length} open connections are named "${wanted}".`,
        "Pass `connection` with the id of one of the open connections below.",
        details,
      );
    }
    const approved = open.filter((connection) => this.grants.has(connection.id));
    if (approved.length === 1) {
      return approved[0];
    }
    if (open.length === 1) {
      return open[0];
    }
    throw mcpError(
      "AMBIGUOUS_CONNECTION",
      `${open.length} connections are open.`,
      "Pass `connection` with the name or id of one of the open connections below.",
      details,
    );
  }

  /**
   * Opens the approval request in the app. It belongs to the session, not to
   * the tool call that started it: it stays open when that call stops
   * waiting, and later calls wait for the same answer.
   */
  private requestApproval(
    connection: OpenConnection,
    clientName: string,
  ): Promise<Grant> {
    const approval = this.call(
      "requestAccess",
      { connection: connection.id, clientName },
      this.lifetime.signal,
    )
      .then(({ token }) => {
        if (this.disposed) {
          this.runner.revokeClient(token);
          throw new CancelError("", "The MCP connection closed.");
        }
        const grant = { token, connection };
        this.grants.set(connection.id, grant);
        this.refusals.delete(connection.id);
        return grant;
      })
      .catch((error) => {
        if (isCliError(error) && error.code === "APPROVAL_DENIED") {
          const denial = mcpError(
            "APPROVAL_DENIED",
            `The user denied access to "${connection.name}".`,
            "Don't ask again unless the user wants to. Then call `request_access`.",
          );
          this.refusals.set(connection.id, { state: "denied", error: denial });
          throw denial;
        }
        throw error;
      })
      .finally(() => {
        this.approvals.delete(connection.id);
      });
    // Nobody may be waiting by the time the user answers.
    approval.catch(() => {});
    this.approvals.set(connection.id, approval);
    return approval;
  }

  private async waitForApproval(
    approval: Promise<Grant>,
    connection: OpenConnection,
    signal?: AbortSignal,
  ): Promise<Grant> {
    const timeout = sleep(this.approvalWaitMs);
    const cancelled = aborted(signal);
    try {
      const outcome = await Promise.race([
        approval,
        timeout.promise,
        cancelled.promise,
      ]);
      if (outcome === "timeout") {
        throw mcpError(
          "APPROVAL_PENDING",
          `Waiting for the user to approve access to "${connection.name}" in Beekeeper Studio.`,
          "Ask the user to answer the request in Beekeeper Studio, then call the tool again. " +
            "The request stays open until it is answered.",
        );
      }
      if (outcome === "aborted") {
        throw new CancelError("", "The request was cancelled.");
      }
      return outcome;
    } finally {
      timeout.cancel();
      cancelled.cancel();
    }
  }
}
