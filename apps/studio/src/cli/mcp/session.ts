import {
  CancelError,
  CliError,
  Client,
  isCliError,
  OpenConnection,
} from "@beekeeperstudio/rpc";
import { mcpError } from "./errors";

/**
 * How long a tool call waits for the user to answer an approval request
 * before it returns. Kept under the 60 second request timeout that many MCP
 * clients use; the request itself stays open in the app until it is answered.
 */
export const DEFAULT_APPROVAL_WAIT_MS = 30_000;

/** How long revoking the tokens may take when the server shuts down. */
const REVOKE_TIMEOUT_MS = 2_000;

/** The token no longer works: the app restarted, the user revoked it, or the connection closed. */
const ENDED_CODES: ReadonlySet<string> = new Set([
  "INVALID_TOKEN",
  "CONNECTION_CLOSED",
  "NOT_APPROVED",
]);

export interface Grant {
  token: string;
  connection: OpenConnection;
}

export type AccessState = "approved" | "waiting" | "denied" | "none";

export interface SessionConnection extends OpenConnection {
  /** What this MCP server holds for the connection. */
  access: AccessState;
}

export interface CallContext {
  /** Aborted when the MCP client cancels the tool call. */
  signal?: AbortSignal;
  /** Shown in the approval request, if the call needs one. */
  clientName: () => string;
}

export interface McpSessionOptions {
  client: Client;
  /** Connection to use when a tool call names none. Name or id. */
  connection?: string;
  /** See DEFAULT_APPROVAL_WAIT_MS. */
  approvalWaitMs?: number;
}

function sleep(ms: number): { promise: Promise<"timeout">; cancel: () => void } {
  let timer: ReturnType<typeof setTimeout>;
  const promise = new Promise<"timeout">((resolve) => {
    timer = setTimeout(() => resolve("timeout"), ms);
    // a pending approval must not keep the process alive once stdin closes
    timer.unref?.();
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
 * The state one `bks mcp` process keeps between tool calls: a token for each
 * connection the user approved, and the approval requests still waiting for
 * an answer. The model never sees a token.
 */
export class McpSession {
  readonly client: Client;
  private readonly defaultConnection?: string;
  private readonly approvalWaitMs: number;

  /** Approved tokens, by connection id. */
  private readonly grants = new Map<string, Grant>();
  /** Approval requests waiting for the user, by connection id. */
  private readonly approvals = new Map<string, Promise<Grant>>();
  /** Connections the user denied, by connection id, so later calls don't ask again on their own. */
  private readonly denials = new Map<string, CliError>();
  /** Cancels the approval requests still open when the server stops. */
  private readonly lifetime = new AbortController();
  private disposed = false;

  constructor(options: McpSessionOptions) {
    this.client = options.client;
    this.defaultConnection = options.connection;
    this.approvalWaitMs = options.approvalWaitMs ?? DEFAULT_APPROVAL_WAIT_MS;
  }

  get socketPath(): string {
    return this.client.socketPath;
  }

  /** The open connections, with what this server holds for each. */
  async connections(signal?: AbortSignal): Promise<SessionConnection[]> {
    const open = await this.openConnections(signal);
    return open.map((connection) => ({
      ...connection,
      access: this.accessState(connection.id),
    }));
  }

  /**
   * Resolves the connection a tool call is for and makes sure it is approved,
   * asking the user if needed. `explicit` is for request_access, which asks
   * again even after the user denied.
   */
  async access(
    nameOrId: string | undefined,
    context: CallContext,
    { explicit = false } = {},
  ): Promise<Grant> {
    const open = await this.openConnections(context.signal);
    const connection = this.select(open, nameOrId);
    const granted = this.grants.get(connection.id);
    if (granted) {
      return granted;
    }
    if (explicit) {
      this.denials.delete(connection.id);
    }
    const denial = this.denials.get(connection.id);
    if (denial) {
      throw denial;
    }
    const approval =
      this.approvals.get(connection.id) ??
      this.requestApproval(connection, context.clientName());
    return await this.waitForApproval(approval, connection, context.signal);
  }

  /**
   * Runs `request` with the token for the connection, asking for approval
   * first if needed. Forgets the token when the app says it no longer works,
   * so the next call asks again.
   */
  async run<T>(
    nameOrId: string | undefined,
    context: CallContext,
    request: (token: string) => Promise<T>,
  ): Promise<{ value: T; connection: OpenConnection }> {
    const grant = await this.access(nameOrId, context);
    try {
      return { value: await request(grant.token), connection: grant.connection };
    } catch (error) {
      if (isCliError(error) && ENDED_CODES.has(error.code)) {
        this.forget(grant.connection.id, grant.token);
        throw mcpError(
          error.code,
          `Access to "${grant.connection.name}" has ended: ${error.message}`,
          "The user may have revoked it, or the connection was closed or reconnected. " +
            "Call the tool again to ask for access again.",
        );
      }
      throw error;
    }
  }

  /** Cancels the approval requests still open and revokes every token, so the app lists no stale clients. */
  async dispose(): Promise<void> {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.lifetime.abort();
    const tokens = [...this.grants.values()].map((grant) => grant.token);
    this.grants.clear();
    await this.revoke(tokens);
  }

  private accessState(connectionId: string): AccessState {
    if (this.grants.has(connectionId)) {
      return "approved";
    }
    if (this.approvals.has(connectionId)) {
      return "waiting";
    }
    if (this.denials.has(connectionId)) {
      return "denied";
    }
    return "none";
  }

  private async openConnections(signal?: AbortSignal): Promise<OpenConnection[]> {
    const { connections } = await this.client.getConnections({ signal });
    const open = new Set(connections.map((connection) => connection.id));
    // Tokens for closed connections are dead in the app already.
    for (const id of [...this.grants.keys(), ...this.denials.keys()]) {
      if (!open.has(id)) {
        this.grants.delete(id);
        this.denials.delete(id);
      }
    }
    return connections;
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
    const wanted = (nameOrId ?? this.defaultConnection)?.trim();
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
    const approval = this.client
      .requestAccess(
        { connection: connection.id, clientName },
        { signal: this.lifetime.signal },
      )
      .then(async ({ token }) => {
        if (this.disposed) {
          await this.revoke([token]);
          throw new CancelError("", "The MCP server stopped.");
        }
        const grant = { token, connection };
        this.grants.set(connection.id, grant);
        return grant;
      })
      .catch((error) => {
        if (isCliError(error) && error.code === "APPROVAL_DENIED") {
          const denial = mcpError(
            "APPROVAL_DENIED",
            `The user denied access to "${connection.name}".`,
            "Don't ask again unless the user wants to. Then call `request_access`.",
          );
          this.denials.set(connection.id, denial);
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

  private forget(connectionId: string, token: string): void {
    if (this.grants.get(connectionId)?.token === token) {
      this.grants.delete(connectionId);
    }
  }

  private async revoke(tokens: string[]): Promise<void> {
    if (tokens.length === 0) {
      return;
    }
    const revoked = Promise.allSettled(
      tokens.map((token) => this.client.revoke({ token })),
    );
    const timeout = sleep(REVOKE_TIMEOUT_MS);
    try {
      await Promise.race([revoked, timeout.promise]);
    } finally {
      timeout.cancel();
    }
  }
}
