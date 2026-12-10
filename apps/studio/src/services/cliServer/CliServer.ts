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
  type Reply,
} from "@beekeeperstudio/rpc";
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
import type rawLog from "@bksLogger";
import type { CliServerOptions, PendingClient } from "./types";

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
  private readonly log?: ReturnType<typeof rawLog.scope>;
  readonly pendingClients = new Map<string, PendingClient>();

  constructor(options: CliServerOptions) {
    super(options.port);

    this.bksConfig = options.bksConfig;
    this.log = options.log;
    this.logRequest = this.logRequest.bind(this);
    this.validateRequest = this.validateRequest.bind(this);
    this.requestAccess = this.requestAccess.bind(this);
    this.revokeToken = this.revokeToken.bind(this);
  }

  initialize(): void {
    super.initialize();

    this.on("beforeRequest", this.validateRequest);
    this.on("aroundRequest", this.logRequest);
    this.on("aroundRequest", this.requirePermission);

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
  }

  private async validateRequest(args: unknown, context: CliRequestContext) {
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

    const method = context.request.name;
    const token = args?.["token"];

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

    const client = getConnectedStates()
      .flatMap((connectionState) => connectionState.cliClients)
      .find((client) => client.token === token);

    if (!client) {
      throw new CliError("INVALID_TOKEN", "The token is not valid.", {
        hint: "Run `bks request-access` to get a new token.",
      });
    }

    context.client = client;
    context.state = state(client.connectionId);
  }

  private async logRequest(
    _args: unknown,
    context: CliRequestContext,
    next: () => Promise<unknown>,
  ): Promise<unknown> {
    this.onActivityStarted(context);
    try {
      const data = await next();
      this.onActivityEnded(context, {
        id: context.request.id,
        type: "reply",
        data,
      });
      return data;
    } catch (e) {
      this.onActivityEnded(context, {
        id: context.request.id,
        type: "error",
        error: e?.message ?? String(e),
        errorCode: e?.code,
      });
      throw e;
    }
  }

  private onActivityStarted(context: CliRequestContext): void {
    const [entry] = redactMessage({
      data: [buildStartedEntry(context)],
    } as any).data;
    context.state?.rendererClient.notify("cli/activityStarted", entry);
    this.log?.info(entry);
  }

  private onActivityEnded(context: CliRequestContext, reply: Reply): void {
    const [entry] = redactMessage({
      data: [buildEndedEntry(context, reply)],
    } as any).data;
    context.state?.rendererClient.notify("cli/activityEnded", entry);
    this.log?.info(entry);
  }

  private async requirePermission(
    _args: unknown,
    context: CliRequestContext,
    next: () => Promise<unknown>,
  ): Promise<unknown> {
    const method = context.request.name;

    if (TOKENLESS_METHODS.includes(method)) {
      return next();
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

    return next();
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
    connectionState.port?.postMessage({ type: "cli/grantsChanged", input: {} });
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
        connectionState.port?.postMessage({
          type: "cli/grantsChanged",
          input: {},
        });
      }
    }
  }
}
