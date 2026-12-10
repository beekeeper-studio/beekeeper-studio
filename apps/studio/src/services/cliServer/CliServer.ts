import {
  QUERY_ACCESS_EXECUTION_TYPES,
  CliError,
  WRITE_EXECUTION_TYPES,
  type Access,
  type MethodName,
  type ApprovalRequester,
  type RequestAccessParams,
  type RequestAccessResult,
  type OpenConnection,
  type RevokeTokenParams,
} from "@beekeeperstudio/rpc";
import type { JSONRPCResponse } from "json-rpc-2.0";
import { getConnectedStates, state } from "@/handlers/handlerState";
import _ from "lodash";
import type { AccessKey, CliRequestContext } from "./types";
import { listOpenConnections } from "./methods/listOpenConnections";
import { listSchemas } from "./methods/listSchemas";
import { listTables } from "./methods/listTables";
import { listViews } from "./methods/listViews";
import { listMaterializedViews } from "./methods/listMaterializedViews";
import { listRoutines } from "./methods/listRoutines";
import { listTableColumns } from "./methods/listTableColumns";
import { getTableKeys } from "./methods/getTableKeys";
import { listTableIndexes } from "./methods/listTableIndexes";
import { listTableTriggers } from "./methods/listTableTriggers";
import { executeQuery } from "./methods/executeQuery";
import { openTab } from "./methods/openTab";
import { switchTab } from "./methods/switchTab";
import { listSavedQueries } from "./methods/listSavedQueries";
import { getSavedQuery } from "./methods/getSavedQuery";
import { createSavedQuery } from "./methods/createSavedQuery";
import { updateSavedQuery } from "./methods/updateSavedQuery";
import { CHANGE_ACCESS_HINT, confirm } from "./helpers";
import { buildEndedEntry, buildStartedEntry, hashToken } from "./auditLog";
import { redactMessage } from "@/lib/log/redact";
import { RpcServer } from "@beekeeperstudio/rpc/internal";
import type { LogFunctions } from "@bksLogger";
import type { CliServerOptions, PendingClient } from "./types";
import { McpSession } from "./mcp/session";
import {
  MCP_PROTOCOL_METHODS,
  callToolResult,
  discoverResult,
  initializeResult,
  listToolsResult,
} from "./mcp/handlers";

const PERMISSION_LABELS: Record<AccessKey, string> = {
  listSchemas: "list schemas",
  listTables: "list tables",
  listViews: "list views",
  listMaterializedViews: "list materialized views",
  listRoutines: "list routines",
  listTableColumns: "read table columns",
  getTableKeys: "read table keys",
  listTableIndexes: "read table indexes",
  listTableTriggers: "read table triggers",
  openTab: "open tabs",
  switchTab: "switch tabs",
  listSavedQueries: "list saved queries",
  getSavedQuery: "read saved queries",
  createSavedQuery: "create saved queries",
  updateSavedQuery: "edit saved queries",
};

const TOKENLESS_METHODS: readonly string[] = [
  "listOpenConnections",
  "requestAccess",
] satisfies MethodName[];

function normalizeClientName(raw: unknown): string {
  const name = typeof raw === "string" ? raw.trim().slice(0, 100) : "";
  return name || "Unknown client";
}

/** The socket server for bks. Refuses every call while the CLI is switched off, so bks can say so instead of finding nothing to talk to. */
export class CliServer extends RpcServer {
  private readonly bksConfig: CliServerOptions["bksConfig"];
  private readonly log?: LogFunctions;
  private readonly appVersion: string;
  private readonly mcpApprovalWaitMs?: number;
  readonly pendingClients = new Map<string, PendingClient>();
  /** One MCP session per open MCP connection, by the connection id the port assigns. */
  private readonly mcpSessions = new Map<string, McpSession>();

  constructor(options: CliServerOptions) {
    super(options.port);

    this.bksConfig = options.bksConfig;
    this.log = options.log;
    this.appVersion = options.appVersion ?? "0.0.0";
    this.mcpApprovalWaitMs = options.mcpApprovalWaitMs;
    this.logActivityStarted = this.logActivityStarted.bind(this);
    this.logActivityEnded = this.logActivityEnded.bind(this);
    this.validateRequest = this.validateRequest.bind(this);
    this.requestAccess = this.requestAccess.bind(this);
    this.revokeToken = this.revokeToken.bind(this);
  }

  initialize(): void {
    super.initialize();

    this.on("beforeReceive", this.identifyClient);
    this.on("beforeReceive", this.logActivityStarted);
    this.on("afterReceive", this.logActivityEnded);
    this.on("beforeInvocation", this.validateRequest);
    this.on("beforeInvocation", this.requirePermission);

    this.onRequest("listOpenConnections", listOpenConnections);
    this.onRequest("listSchemas", listSchemas);
    this.onRequest("listTables", listTables);
    this.onRequest("listViews", listViews);
    this.onRequest("listMaterializedViews", listMaterializedViews);
    this.onRequest("listRoutines", listRoutines);
    this.onRequest("listTableColumns", listTableColumns);
    this.onRequest("getTableKeys", getTableKeys);
    this.onRequest("listTableIndexes", listTableIndexes);
    this.onRequest("listTableTriggers", listTableTriggers);
    this.onRequest("executeQuery", executeQuery);
    this.onRequest("openTab", openTab);
    this.onRequest("switchTab", switchTab);
    this.onRequest("listSavedQueries", listSavedQueries);
    this.onRequest("getSavedQuery", getSavedQuery);
    this.onRequest("createSavedQuery", createSavedQuery);
    this.onRequest("updateSavedQuery", updateSavedQuery);
    this.onRequest("requestAccess", this.requestAccess);
    this.onRequest("revokeToken", this.revokeToken);

    // The MCP protocol, served to `bks mcp` over the same socket. These are
    // plain JSON-RPC methods; tools/call runs a CLI method through the checks
    // and audit log above, so the model never holds a token.
    this.onRequest("initialize", this.mcpInitialize);
    this.onRequest("server/discover", this.mcpDiscover);
    this.onRequest("tools/list", this.mcpListTools);
    this.onRequest("tools/call", this.mcpCallTool);
    this.onRequest("ping", this.mcpPing);
    this.onNotification("notifications/initialized", () => {});
    // MCP cancellation. The port already cancels a connection's calls when it
    // closes; a mid-call notifications/cancelled is a no-op for now.
    this.onNotification("notifications/cancelled", () => {});
  }

  /** The session for an MCP connection, created on its first request. */
  private sessionFor(context: CliRequestContext): McpSession {
    const connectionId = context.connectionId;
    if (!connectionId) {
      throw new CliError(
        "INTERNAL",
        "An MCP request arrived without a connection.",
      );
    }
    let session = this.mcpSessions.get(connectionId);
    if (!session) {
      session = new McpSession({
        runner: this,
        isApproved: (token) => this.isApprovedInApp(token),
        approvalWaitMs: this.mcpApprovalWaitMs,
      });
      this.mcpSessions.set(connectionId, session);
    }
    return session;
  }

  /** Whether the app still holds an approval for the token. */
  private isApprovedInApp(token: string): boolean {
    return getConnectedStates().some((connectionState) =>
      connectionState.cliClients.some((client) => client.token === token),
    );
  }

  /** Ends an MCP connection's session, revoking what it was approved for. Call when its socket closes. */
  endMcpSession(connectionId: string): void {
    const session = this.mcpSessions.get(connectionId);
    if (session) {
      this.mcpSessions.delete(connectionId);
      session.dispose();
    }
  }

  private mcpInitialize = (params: unknown, context: CliRequestContext) =>
    initializeResult(params as never, this.sessionFor(context), this.appVersion);

  private mcpDiscover = () => discoverResult();

  private mcpListTools = () => listToolsResult();

  private mcpPing = () => ({});

  private mcpCallTool = (params: unknown, context: CliRequestContext) =>
    callToolResult(this.sessionFor(context), params as never, context.signal);

  private async validateRequest(params: unknown, context: CliRequestContext) {
    if (MCP_PROTOCOL_METHODS.has(context.request.method)) {
      return;
    }
    if (this.bksConfig.cliSystem.disabled) {
      throw new CliError(
        "CLI_DISABLED",
        "The CLI is switched off in Beekeeper Studio.",
        {
          hint:
            "Turn on Enable CLI in Beekeeper Studio: " +
            "click the CLI icon at the bottom left, or open File > Config > CLI.",
        },
      );
    }

    const method = context.request.method;
    const token = params?.["token"];

    if (token == null && TOKENLESS_METHODS.includes(method)) {
      return;
    }

    if (token == null && !TOKENLESS_METHODS.includes(method)) {
      throw new CliError("NOT_APPROVED", "This command needs a token.", {
        hint:
          "Run `bks request-access`, approve it in Beekeeper Studio, " +
          "then pass the token it prints with --token.",
      });
    }

    if (!context.client) {
      throw new CliError("INVALID_TOKEN", "The token is not valid.", {
        hint: "Run `bks request-access` to get a new token.",
      });
    }
  }

  private identifyClient(context: CliRequestContext): void {
    const token = context.request.params?.["token"];
    if (token == null) {
      return;
    }

    const client = getConnectedStates()
      .flatMap((connectionState) => connectionState.cliClients)
      .find((client) => client.token === token);

    if (!client) {
      return;
    }

    context.client = client;
    context.state = state(client.connectionId);
  }

  private logActivityStarted(context: CliRequestContext): void {
    // The MCP handshake and tools/* aren't logged; the CLI call tools/call makes is.
    if (MCP_PROTOCOL_METHODS.has(context.request.method)) {
      return;
    }
    const [entry] = redactMessage({
      data: [buildStartedEntry(context)],
    } as any).data;
    context.state?.rendererClient.notify("cli/activityStarted", entry);
    this.log?.info(entry);
  }

  private logActivityEnded(
    context: CliRequestContext,
    response: JSONRPCResponse,
  ): void {
    if (MCP_PROTOCOL_METHODS.has(context.request.method)) {
      return;
    }
    const [entry] = redactMessage({
      data: [buildEndedEntry(context, response)],
    } as any).data;
    context.state?.rendererClient.notify("cli/activityEnded", entry);
    this.log?.info(entry);
  }

  private async requirePermission(
    _params: unknown,
    context: CliRequestContext,
  ): Promise<void> {
    const method = context.request.method;

    if (MCP_PROTOCOL_METHODS.has(method) || TOKENLESS_METHODS.includes(method)) {
      return;
    }

    const permission = context.client.access[method];

    if (permission === "deny") {
      throw new CliError(
        "NOT_PERMITTED",
        `This client is not allowed to ${PERMISSION_LABELS[method]} on this connection.`,
        { hint: CHANGE_ACCESS_HINT },
      );
    }

    if (permission === "always-ask") {
      await confirm(context, PERMISSION_LABELS[method]);
    }
  }

  /** Makes a token for the client once the user approves it on a connection. */
  private async requestAccess(
    params: RequestAccessParams,
    context: CliRequestContext,
  ): Promise<RequestAccessResult> {
    const result = await listOpenConnections({}, context);
    const all = result.connections;
    const details = { connections: all };

    if (all.length === 0) {
      throw new CliError(
        "NO_OPEN_CONNECTIONS",
        "No database connection is open in Beekeeper Studio.",
        {
          hint:
            "Connect to a database in the Beekeeper Studio app, " +
            "then run the command again.",
        },
      );
    }

    let selected: OpenConnection;
    if (params.connection) {
      const needle = params.connection.trim().toLowerCase();
      const matches = all.filter(
        (item) =>
          item.id === params.connection.trim() ||
          item.name.toLowerCase() === needle,
      );
      if (matches.length === 0) {
        throw new CliError(
          "UNKNOWN_CONNECTION",
          `No open connection is named "${params.connection}".`,
          {
            hint:
              "Pass --connection with the exact name or id " +
              "of one of the open connections below.",
            details,
          },
        );
      }
      if (matches.length > 1) {
        throw new CliError(
          "AMBIGUOUS_CONNECTION",
          `${matches.length} open connections are named "${params.connection}".`,
          {
            hint: "Pass --connection with the id of one of the open connections below.",
            details,
          },
        );
      }
      selected = matches[0];
    } else if (all.length === 1) {
      selected = all[0];
    } else {
      throw new CliError(
        "AMBIGUOUS_CONNECTION",
        `${all.length} connections are open.`,
        {
          hint:
            "Pass --connection with the name or id " +
            "of one of the open connections below.",
          details,
        },
      );
    }

    const pending = this.pendingClients.get(selected.id);
    if (pending) {
      throw new CliError(
        "APPROVAL_PENDING",
        `${pending.name} is already waiting for approval on "${selected.name}".`,
        {
          hint: "Run `bks request-access` again once that request is answered.",
        },
      );
    }

    const token = `bks_${crypto.randomUUID()}`;
    const clientName = normalizeClientName(params.clientName);
    const requester: ApprovalRequester = {
      token,
      clientName,
      connectionName: selected.name,
      readOnlyMode: selected.readOnlyMode,
    };

    this.pendingClients.set(selected.id, { name: clientName });
    let reply: Access | false;
    try {
      reply = await state(selected.id).rendererClient.request(
        "cli/requestAccess",
        { ...requester },
        { signal: context.signal },
      );
    } catch (error) {
      if (context.signal?.aborted || error.code === "APPROVAL_DENIED") {
        reply = false;
      } else {
        throw error;
      }
    } finally {
      this.pendingClients.delete(selected.id);
    }

    if (!reply) {
      throw new CliError(
        "APPROVAL_DENIED",
        `Approval for "${selected.name}" was denied for ${clientName}.`,
        { hint: "Run `bks request-access` again to ask again." },
      );
    }

    const access: Access = { ...reply };
    _.map(QUERY_ACCESS_EXECUTION_TYPES, (type, key) => {
      if (selected.readOnlyMode && WRITE_EXECUTION_TYPES.includes(type)) {
        access[key] = "deny";
      }
    });
    const connectionState = state(selected.id);
    const client = {
      id: hashToken(token),
      token,
      name: clientName,
      connectionId: selected.id,
      access,
      approvedAt: Date.now(),
    };
    connectionState.cliClients.push(client);
    context.client = client;
    connectionState.rendererClient?.notify(
      "cli/clientsChanged",
      connectionState.cliClients,
    );
    return { token };
  }

  private async revokeToken(
    params: RevokeTokenParams,
    _context: CliRequestContext,
  ): Promise<void> {
    this.revokeClient(params.token);
  }

  /** Removes the client's approval on every connection. */
  revokeClient(token: string): void {
    for (const connectionState of getConnectedStates()) {
      const remaining = connectionState.cliClients.filter(
        (client) => client.token !== token,
      );
      if (remaining.length !== connectionState.cliClients.length) {
        connectionState.cliClients = remaining;
        connectionState.rendererClient?.notify(
          "cli/clientsChanged",
          connectionState.cliClients,
        );
      }
    }
  }
}
