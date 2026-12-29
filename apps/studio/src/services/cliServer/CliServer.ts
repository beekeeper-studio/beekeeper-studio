import { RpcServer } from "@beekeeperstudio/rpc";
import {
  CliError,
  QUERY_ACCESS_EXECUTION_TYPES,
  WRITE_EXECUTION_TYPES,
  type Access,
  type MethodName,
  type ApprovalRequester,
  type RequestAccessParams,
  type RequestAccessResult,
  type OpenConnection,
  type RevokeTokenParams,
} from "@beekeeperstudio/client";
import type { JSONRPCResponse } from "json-rpc-2.0";
import { getConnectedStates, state } from "@/handlers/handlerState";
import _ from "lodash";
import { z } from "zod";
import { tokenProp } from "@/cli/params";
import type { AccessKey, CliRequestContext } from "./types";
import {
  listOpenConnections,
  listOpenConnectionsParamsSchema,
} from "./methods/listOpenConnections";
import {
  listSchemas,
  listSchemasParamsSchema,
} from "./methods/listSchemas";
import {
  listTables,
  listTablesParamsSchema,
} from "./methods/listTables";
import {
  listViews,
  listViewsParamsSchema,
} from "./methods/listViews";
import {
  listMaterializedViews,
  listMaterializedViewsParamsSchema,
} from "./methods/listMaterializedViews";
import {
  listRoutines,
  listRoutinesParamsSchema,
} from "./methods/listRoutines";
import {
  listTableColumns,
  listTableColumnsParamsSchema,
} from "./methods/listTableColumns";
import { getTableKeys, getTableKeysParamsSchema } from "./methods/getTableKeys";
import {
  listTableIndexes,
  listTableIndexesParamsSchema,
} from "./methods/listTableIndexes";
import {
  listTableTriggers,
  listTableTriggersParamsSchema,
} from "./methods/listTableTriggers";
import { executeQuery, executeQueryParamsSchema } from "./methods/executeQuery";
import { openTab, openTabParamsSchema } from "./methods/openTab";
import { switchTab, switchTabParamsSchema } from "./methods/switchTab";
import {
  listTabs,
  listTabsParamsSchema,
} from "./methods/listTabs";
import { getTab, getTabParamsSchema } from "./methods/getTab";
import {
  openTableTab,
  openTableTabParamsSchema,
} from "./methods/openTableTab";
import {
  openTableStructureTab,
  openTableStructureTabParamsSchema,
} from "./methods/openTableStructureTab";
import {
  openSavedQueryTab,
  openSavedQueryTabParamsSchema,
} from "./methods/openSavedQueryTab";
import { updateTab, updateTabParamsSchema } from "./methods/updateTab";
import { closeTab, closeTabParamsSchema } from "./methods/closeTab";
import {
  getQueryTabResult,
  getQueryTabResultParamsSchema,
} from "./methods/getQueryTabResult";
import {
  listSavedQueries,
  listSavedQueriesParamsSchema,
} from "./methods/listSavedQueries";
import { getSavedQuery, getSavedQueryParamsSchema } from "./methods/getSavedQuery";
import {
  getTableTabData,
  getTableTabDataParamsSchema,
} from "./methods/getTableTabData";
import {
  createSavedQuery,
  createSavedQueryParamsSchema,
} from "./methods/createSavedQuery";
import {
  updateSavedQuery,
  updateSavedQueryParamsSchema,
} from "./methods/updateSavedQuery";
import {
  deleteSavedQuery,
  deleteSavedQueryParamsSchema,
} from "./methods/deleteSavedQuery";
import { CHANGE_ACCESS_HINT } from "./helpers";
import { buildEndedEntry, buildStartedEntry, hashToken } from "./auditLog";
import { redactMessage } from "@/lib/log/redact";
import type { LogFunctions } from "@bksLogger";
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
  openTab: "open query tabs",
  switchTab: "switch tabs",
  listTabs: "list tabs",
  getTab: "read tabs",
  openTableTab: "open table tabs",
  openTableStructureTab: "open table structure tabs",
  openSavedQueryTab: "open saved query tabs",
  updateTab: "edit query tabs",
  closeTab: "close tabs",
  getQueryTabResult: "read query results",
  getTableTabData: "read table tab rows",
  listSavedQueries: "list saved queries",
  getSavedQuery: "read saved queries",
  createSavedQuery: "create saved queries",
  updateSavedQuery: "edit saved queries",
  deleteSavedQuery: "delete saved queries",
};

const requestAccessParamsSchema = z.object({
  connection: z.string().optional(),
  clientName: z.string().optional(),
});

const revokeTokenParamsSchema = z.object({ token: tokenProp });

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
  readonly pendingClients = new Map<string, PendingClient>();

  constructor(options: CliServerOptions) {
    super(options.port);

    this.bksConfig = options.bksConfig;
    this.log = options.log;
    this.logActivityStarted = this.logActivityStarted.bind(this);
    this.logActivityEnded = this.logActivityEnded.bind(this);
    this.validateRequest = this.validateRequest.bind(this);
    this.requestAccess = this.requestAccess.bind(this);
    this.revokeToken = this.revokeToken.bind(this);
  }

  initialize(): void {
    this.on("beforeReceive", this.identifyClient);
    this.on("beforeReceive", this.logActivityStarted);
    this.on("afterReceive", this.logActivityEnded);
    this.on("beforeInvocation", this.validateRequest);
    this.on("beforeInvocation", this.requirePermission);

    this.addMethod("listOpenConnections", listOpenConnections, {
      paramsSchema: listOpenConnectionsParamsSchema,
    });
    this.addMethod("listSchemas", listSchemas, {
      paramsSchema: listSchemasParamsSchema,
    });
    this.addMethod("listTables", listTables, {
      paramsSchema: listTablesParamsSchema,
    });
    this.addMethod("listViews", listViews, {
      paramsSchema: listViewsParamsSchema,
    });
    this.addMethod("listMaterializedViews", listMaterializedViews, {
      paramsSchema: listMaterializedViewsParamsSchema,
    });
    this.addMethod("listRoutines", listRoutines, {
      paramsSchema: listRoutinesParamsSchema,
    });
    this.addMethod("listTableColumns", listTableColumns, {
      paramsSchema: listTableColumnsParamsSchema,
    });
    this.addMethod("getTableKeys", getTableKeys, {
      paramsSchema: getTableKeysParamsSchema,
    });
    this.addMethod("listTableIndexes", listTableIndexes, {
      paramsSchema: listTableIndexesParamsSchema,
    });
    this.addMethod("listTableTriggers", listTableTriggers, {
      paramsSchema: listTableTriggersParamsSchema,
    });
    this.addMethod("executeQuery", executeQuery, {
      paramsSchema: executeQueryParamsSchema,
    });
    this.addMethod("openTab", openTab, {
      paramsSchema: openTabParamsSchema,
    });
    this.addMethod("switchTab", switchTab, {
      paramsSchema: switchTabParamsSchema,
    });
    this.addMethod("listTabs", listTabs, {
      paramsSchema: listTabsParamsSchema,
    });
    this.addMethod("getTab", getTab, { paramsSchema: getTabParamsSchema });
    this.addMethod("openTableTab", openTableTab, {
      paramsSchema: openTableTabParamsSchema,
    });
    this.addMethod("openTableStructureTab", openTableStructureTab, {
      paramsSchema: openTableStructureTabParamsSchema,
    });
    this.addMethod("openSavedQueryTab", openSavedQueryTab, {
      paramsSchema: openSavedQueryTabParamsSchema,
    });
    this.addMethod("updateTab", updateTab, {
      paramsSchema: updateTabParamsSchema,
    });
    this.addMethod("closeTab", closeTab, {
      paramsSchema: closeTabParamsSchema,
    });
    this.addMethod("getQueryTabResult", getQueryTabResult, {
      paramsSchema: getQueryTabResultParamsSchema,
    });
    this.addMethod("getTableTabData", getTableTabData, {
      paramsSchema: getTableTabDataParamsSchema,
    });
    this.addMethod("listSavedQueries", listSavedQueries, {
      paramsSchema: listSavedQueriesParamsSchema,
    });
    this.addMethod("getSavedQuery", getSavedQuery, {
      paramsSchema: getSavedQueryParamsSchema,
    });
    this.addMethod("createSavedQuery", createSavedQuery, {
      paramsSchema: createSavedQueryParamsSchema,
    });
    this.addMethod("updateSavedQuery", updateSavedQuery, {
      paramsSchema: updateSavedQueryParamsSchema,
    });
    this.addMethod("deleteSavedQuery", deleteSavedQuery, {
      paramsSchema: deleteSavedQueryParamsSchema,
    });
    this.addMethod("requestAccess", this.requestAccess, {
      paramsSchema: requestAccessParamsSchema,
    });
    this.addMethod("revokeToken", this.revokeToken, {
      paramsSchema: revokeTokenParamsSchema,
    });
  }

  private async validateRequest(params: unknown, context: CliRequestContext) {
    if (this.bksConfig.cliSystem.disabled) {
      throw new CliError(
        "CLI_DISABLED",
        "The CLI is switched off in Beekeeper Studio.",
        {
          hint:
            "Turn on Enable CLI in Beekeeper Studio: " +
            "click the CLI icon at the bottom left, or open Settings > MCP / CLI.",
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
    const [entry] = redactMessage({
      data: [buildStartedEntry(context)],
    } as any).data;
    context.state?.rendererClient.notify("cli/activityStarted", entry);
    this.log?.info(entry);
  }

  private logActivityEnded(
    context: CliRequestContext,
    response: JSONRPCResponse | null,
  ): void {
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

    if (TOKENLESS_METHODS.includes(method)) {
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
      const code = error.data?.code;
      if (code === "CONNECTION_CLOSED" || code === "APP_CLOSED") {
        throw error;
      }
      reply = false;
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
    return { token, ...access };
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
