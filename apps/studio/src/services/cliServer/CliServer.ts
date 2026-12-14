import { RpcServer, isErrorResponse } from "@beekeeperstudio/rpc";
import { limitQuery } from "./mcpHelpers";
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
} from "@/cli/protocol";
import type { JSONRPCResponse } from "json-rpc-2.0";
import { getConnectedStates, state } from "@/handlers/handlerState";
import type { AccessKey, CliRequestContext } from "./types";
import {
  requestAccess,
  requestAccessParamsSchema,
} from "./methods/requestAccess";
import { revokeToken, revokeTokenParamsSchema } from "./methods/revokeToken";
import {
  listOpenConnections,
  listOpenConnectionsTool,
} from "./methods/listOpenConnections";
import {
  listSchemas,
  listSchemasTool,
} from "./methods/listSchemas";
import {
  listTables,
  listTablesTool,
} from "./methods/listTables";
import {
  listViews,
  listViewsTool,
} from "./methods/listViews";
import {
  listMaterializedViews,
  listMaterializedViewsTool,
} from "./methods/listMaterializedViews";
import {
  listRoutines,
  listRoutinesTool,
} from "./methods/listRoutines";
import {
  listTableColumns,
  listTableColumnsParamsSchema,
  listTableColumnsTool,
} from "./methods/listTableColumns";
import {
  getTableKeys,
  getTableKeysParamsSchema,
  getTableKeysTool,
} from "./methods/getTableKeys";
import {
  listTableIndexes,
  listTableIndexesParamsSchema,
  listTableIndexesTool,
} from "./methods/listTableIndexes";
import {
  listTableTriggers,
  listTableTriggersParamsSchema,
  listTableTriggersTool,
} from "./methods/listTableTriggers";
import {
  executeQuery,
  executeQueryParamsSchema,
  executeQueryTool,
} from "./methods/executeQuery";
import {
  openTab,
  openTabParamsSchema,
  openTabTool,
} from "./methods/openTab";
import {
  switchTab,
  switchTabParamsSchema,
  switchTabTool,
} from "./methods/switchTab";
import {
  listSavedQueries,
  listSavedQueriesTool,
} from "./methods/listSavedQueries";
import {
  getSavedQuery,
  getSavedQueryParamsSchema,
  getSavedQueryTool,
} from "./methods/getSavedQuery";
import { listTabs, listTabsTool } from "./methods/listTabs";
import { getTab, getTabParamsSchema, getTabTool } from "./methods/getTab";
import {
  openTableTab,
  openTableTabParamsSchema,
  openTableTabTool,
} from "./methods/openTableTab";
import {
  openTableStructureTab,
  openTableStructureTabParamsSchema,
  openTableStructureTabTool,
} from "./methods/openTableStructureTab";
import {
  openSavedQueryTab,
  openSavedQueryTabParamsSchema,
  openSavedQueryTabTool,
} from "./methods/openSavedQueryTab";
import {
  updateTab,
  updateTabParamsSchema,
  updateTabTool,
} from "./methods/updateTab";
import {
  runQueryTab,
  runQueryTabParamsSchema,
  runQueryTabTool,
} from "./methods/runQueryTab";
import {
  closeTab,
  closeTabParamsSchema,
  closeTabTool,
} from "./methods/closeTab";
import {
  getQueryTabResult,
  getQueryTabResultParamsSchema,
  getQueryTabResultTool,
} from "./methods/getQueryTabResult";
import {
  selectQueryTabResult,
  selectQueryTabResultParamsSchema,
  selectQueryTabResultTool,
} from "./methods/selectQueryTabResult";
import {
  getTableTabData,
  getTableTabDataParamsSchema,
  getTableTabDataTool,
} from "./methods/getTableTabData";
import {
  selectTableTabData,
  selectTableTabDataParamsSchema,
  selectTableTabDataTool,
} from "./methods/selectTableTabData";
import {
  createSavedQuery,
  createSavedQueryParamsSchema,
  createSavedQueryTool,
} from "./methods/createSavedQuery";
import {
  updateSavedQuery,
  updateSavedQueryParamsSchema,
  updateSavedQueryTool,
} from "./methods/updateSavedQuery";
import {
  deleteSavedQuery,
  deleteSavedQueryParamsSchema,
  deleteSavedQueryTool,
} from "./methods/deleteSavedQuery";
import { CHANGE_ACCESS_HINTS, confirm } from "./helpers";
import { buildEndedEntry, buildStartedEntry, hashToken } from "./auditLog";
import { redactMessage } from "@/lib/log/redact";
import type {
  CliClientSnapshot,
  CliServerOptions,
  PendingClient,
} from "./types";
import { requestAccessTool } from "./methods/requestAccess";
import { revokeAccessTool } from "./methods/revokeAccess";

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

const TOKENLESS_METHODS: readonly string[] = [
  "listOpenConnections",
  "requestAccess",
] satisfies MethodName[];

/** The socket server for bks. Refuses every call while the CLI is switched off, so bks can say so instead of finding nothing to talk to. */
export class CliServer extends RpcServer {
  private readonly bksConfig: CliServerOptions["bksConfig"];
  readonly pendingClients = new Map<string, PendingClient>();

  constructor(options: CliServerOptions) {
    super(options.port, options);

    this.bksConfig = options.bksConfig;
    this.logActivityStarted = this.logActivityStarted.bind(this);
    this.logActivityEnded = this.logActivityEnded.bind(this);
    this.validateRequest = this.validateRequest.bind(this);
    this.requestAccess = this.requestAccess.bind(this);
    this.revokeToken = this.revokeToken.bind(this);
    this.revokeMcpClient = this.revokeMcpClient.bind(this);
  }

  initialize(): void {
    this.on("beforeReceive", this.identifyClient);
    this.on("beforeReceive", this.logActivityStarted);
    this.on("afterReceive", this.logActivityEnded);
    this.on("afterReceive", this.limitMcpResult);
    this.on("mcpClosed", this.revokeMcpClient);
    this.on("beforeInvocation", this.validateRequest);
    this.on("beforeInvocation", this.requirePermission);

    this.addMethod("listOpenConnections", listOpenConnections, {
      mcpTool: listOpenConnectionsTool,
    });
    this.addMethod("listSchemas", listSchemas, {
      mcpTool: listSchemasTool,
    });
    this.addMethod("listTables", listTables, {
      mcpTool: listTablesTool,
    });
    this.addMethod("listViews", listViews, {
      mcpTool: listViewsTool,
    });
    this.addMethod("listMaterializedViews", listMaterializedViews, {
      mcpTool: listMaterializedViewsTool,
    });
    this.addMethod("listRoutines", listRoutines, {
      mcpTool: listRoutinesTool,
    });
    this.addMethod("listTableColumns", listTableColumns, {
      paramsSchema: listTableColumnsParamsSchema,
      mcpTool: listTableColumnsTool,
    });
    this.addMethod("getTableKeys", getTableKeys, {
      paramsSchema: getTableKeysParamsSchema,
      mcpTool: getTableKeysTool,
    });
    this.addMethod("listTableIndexes", listTableIndexes, {
      paramsSchema: listTableIndexesParamsSchema,
      mcpTool: listTableIndexesTool,
    });
    this.addMethod("listTableTriggers", listTableTriggers, {
      paramsSchema: listTableTriggersParamsSchema,
      mcpTool: listTableTriggersTool,
    });
    this.addMethod("executeQuery", executeQuery, {
      paramsSchema: executeQueryParamsSchema,
      mcpTool: executeQueryTool,
    });
    this.addMethod("openTab", openTab, {
      paramsSchema: openTabParamsSchema,
      mcpTool: openTabTool,
    });
    this.addMethod("switchTab", switchTab, {
      paramsSchema: switchTabParamsSchema,
      mcpTool: switchTabTool,
    });
    this.addMethod("listTabs", listTabs, { mcpTool: listTabsTool });
    this.addMethod("getTab", getTab, {
      paramsSchema: getTabParamsSchema,
      mcpTool: getTabTool,
    });
    this.addMethod("openTableTab", openTableTab, {
      paramsSchema: openTableTabParamsSchema,
      mcpTool: openTableTabTool,
    });
    this.addMethod("openTableStructureTab", openTableStructureTab, {
      paramsSchema: openTableStructureTabParamsSchema,
      mcpTool: openTableStructureTabTool,
    });
    this.addMethod("openSavedQueryTab", openSavedQueryTab, {
      paramsSchema: openSavedQueryTabParamsSchema,
      mcpTool: openSavedQueryTabTool,
    });
    this.addMethod("updateTab", updateTab, {
      paramsSchema: updateTabParamsSchema,
      mcpTool: updateTabTool,
    });
    this.addMethod("runQueryTab", runQueryTab, {
      paramsSchema: runQueryTabParamsSchema,
      mcpTool: runQueryTabTool,
    });
    this.addMethod("closeTab", closeTab, {
      paramsSchema: closeTabParamsSchema,
      mcpTool: closeTabTool,
    });
    this.addMethod("getQueryTabResult", getQueryTabResult, {
      paramsSchema: getQueryTabResultParamsSchema,
      mcpTool: getQueryTabResultTool,
    });
    this.addMethod("selectQueryTabResult", selectQueryTabResult, {
      paramsSchema: selectQueryTabResultParamsSchema,
      mcpTool: selectQueryTabResultTool,
    });
    this.addMethod("getTableTabData", getTableTabData, {
      paramsSchema: getTableTabDataParamsSchema,
      mcpTool: getTableTabDataTool,
    });
    this.addMethod("selectTableTabData", selectTableTabData, {
      paramsSchema: selectTableTabDataParamsSchema,
      mcpTool: selectTableTabDataTool,
    });
    this.addMethod("listSavedQueries", listSavedQueries, {
      mcpTool: listSavedQueriesTool,
    });
    this.addMethod("getSavedQuery", getSavedQuery, {
      paramsSchema: getSavedQueryParamsSchema,
      mcpTool: getSavedQueryTool,
    });
    this.addMethod("createSavedQuery", createSavedQuery, {
      paramsSchema: createSavedQueryParamsSchema,
      mcpTool: createSavedQueryTool,
    });
    this.addMethod("updateSavedQuery", updateSavedQuery, {
      paramsSchema: updateSavedQueryParamsSchema,
      mcpTool: updateSavedQueryTool,
    });
    this.addMethod("deleteSavedQuery", deleteSavedQuery, {
      paramsSchema: deleteSavedQueryParamsSchema,
      mcpTool: deleteSavedQueryTool,
    });
    this.addMethod("requestAccess", this.requestAccess, {
      mcpTool: requestAccessTool,
    });
    this.addMethod("revokeToken", this.revokeToken, {
      mcpTool: revokeAccessTool,
    });
  }

  private async validateRequest(params: unknown, context: CliRequestContext) {
    if (this.bksConfig.cliSystem.disabled) {
      throw new CliError(
        "CLI_DISABLED",
        "The CLI is switched off in Beekeeper Studio. To turn on Enable CLI, " +
          "click the CLI icon at the bottom left, or open Settings > MCP / CLI.",
      );
    }

    const method = context.request.method;
    const token = params?.["token"];

    if (token == null && TOKENLESS_METHODS.includes(method)) {
      return;
    }

    if (context.mcp && !context.client) {
      throw new CliError(
        "NOT_APPROVED",
        "This client has no access to the connection.",
        {
          hint:
            "With several connections open, pass `connection` with an id from list_open_connections. " +
            "Call `request_access` to ask the user for access. " +
            "If they denied or revoked it, only ask again if they want to.",
        },
      );
    }

    if (token == null && !context.mcp) {
      throw new CliError("NOT_APPROVED", "This command needs a token.", {
        hint:
          "Run `bks request-access`, approve it in Beekeeper Studio, " +
          "then pass the token it prints with --token.",
      });
    }

    if (!context.client) {
      throw new CliError(
        "INVALID_TOKEN",
        "The token is not valid. Request access again to get a new one.",
      );
    }
  }

  private provideDependencies(context: CliRequestContext): void {
    context.appdb = { FavoriteQuery };
    context.connectedStates = getConnectedStates();
    context.pendingClients = this.pendingClients;
  }

  private identifyClient(context: CliRequestContext): void {
    if (context.mcp) {
      const connectionId = context.request.params?.["connection"];
      const approved = getConnectedStates().filter(
        (connectionState) =>
          (!connectionId || connectionState.id === connectionId) &&
          connectionState.findMcpClient(context.mcp.id),
      );

      if (approved.length === 1) {
        context.state = approved[0];
        context.client = approved[0].findMcpClient(context.mcp.id);
      }

      return;
    }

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

  private provideCheckQuery(context: CliRequestContext): void {
    if (!context.client) {
      return;
    }

    context.checkQuery = (sql) =>
      checkQuery(sql, context.state.connection.dialect, {
        LISTING: context.client.access.executeQueryListing,
        INFORMATION: context.client.access.executeQueryInformation,
        MODIFICATION: context.client.access.executeQueryModification,
        ANON_BLOCK: context.client.access.executeQueryAnonBlock,
        TRANSACTION: "allow",
        UNKNOWN: context.client.access.executeQueryUnknown,
      });
  }

  private logActivityStarted(context: CliRequestContext): void {
    const [entry] = redactMessage({
      data: [buildStartedEntry(context)],
    } as any).data;
    context.state?.rendererClient.notify("cli/activityStarted", entry);
    this.log.info(entry);
  }

  private logActivityEnded(
    context: CliRequestContext,
    response: JSONRPCResponse | null,
  ): void {
    const [entry] = redactMessage({
      data: [buildEndedEntry(context, response)],
    } as any).data;
    context.state?.rendererClient.notify("cli/activityEnded", entry);
    this.log.info(entry);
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
        CHANGE_ACCESS_HINTS,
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
    const pickOne =
      "Pass `connection` with the id of one of these open connections:\n" +
      all
        .map(
          (c) =>
            `  - ${c.name} [${c.connectionType}] id=${c.id}${c.readOnlyMode ? " (read only)" : ""}`,
        )
        .join("\n");

    if (all.length === 0) {
      throw new CliError(
        "NO_OPEN_CONNECTIONS",
        "No database connection is open in Beekeeper Studio.",
        {
          hint:
            "Connect to a database in the Beekeeper Studio app, " +
            "then run the command again.",
          mcpHint:
            "Ask the user to connect to a database in Beekeeper Studio, " +
            "then call the tool again.",
        },
      );
    }

    let selected: OpenConnection;
    if (params.connection) {
      const needle = params.connection.trim().toLowerCase();
      const matches = all.filter(
        (item) =>
          item.id === params.connection.trim() ||
          (!context.mcp && item.name.toLowerCase() === needle),
      );
      if (matches.length === 0) {
        throw new CliError(
          "UNKNOWN_CONNECTION",
          `No open connection is named "${params.connection}".`,
          {
            hint:
              "Pass --connection with the exact name or id " +
              "of one of the open connections below.",
            mcpHint: pickOne,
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
            mcpHint: pickOne,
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
          mcpHint: pickOne,
          details,
        },
      );
    }

    if (context.mcp) {
      context.client = state(selected.id).findMcpClient(context.mcp.id);

      if (context.client) {
        return null;
      }
    }

    const pending = this.pendingClients.get(selected.id);
    if (pending) {
      throw new CliError(
        "APPROVAL_PENDING",
        `${pending.name} is already waiting for approval on "${selected.name}".`,
        {
          hint: "Run `bks request-access` again once that request is answered.",
          mcpHint: "Call the tool again once that request is answered.",
        },
      );
    }

    const token = `bks_${crypto.randomUUID()}`;
    const clientName = normalizeClientName(
      context.mcp?.name ?? params.clientName,
    );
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
        {
          hint: "Run `bks request-access` again to ask again.",
          mcpHint:
            "Don't ask again unless the user wants to. Then call `request_access`.",
        },
      );
    }

    const access: Access = { ...reply };
    _.map(QUERY_ACCESS_EXECUTION_TYPES, (type, key) => {
      if (selected.readOnlyMode && WRITE_EXECUTION_TYPES.includes(type)) {
        access[key] = "deny";
      }
    });
    const connectionState = state(selected.id);
    const client: CliClientSnapshot = {
      id: hashToken(token),
      token,
      name: clientName,
      connectionId: selected.id,
      access,
      approvedAt: Date.now(),
    };
    connectionState.cliClients.push(
      context.mcp ? { ...client, mcpId: context.mcp.id } : client,
    );
    context.client = client;
    connectionState.rendererClient?.notify(
      "cli/clientsChanged",
      connectionState.cliClients,
    );
    // An MCP client is recognized by its socket and must not see the token.
    return context.mcp ? null : { token };
  }

  private async revokeToken(
    _params: RevokeTokenParams,
    context: CliRequestContext,
  ): Promise<void> {
    this.revokeClient(context.client.token);
  }

  /** Keeps a query result small enough for a model's context. */
  private limitMcpResult(
    context: CliRequestContext,
    response: JSONRPCResponse | null,
  ): void {
    if (
      context.mcp &&
      context.request.method === "executeQuery" &&
      response &&
      !isErrorResponse(response)
    ) {
      response.result = limitQuery(
        response.result,
        context.request.params["max_rows"],
      );
    }
  }

  private revokeMcpClient(mcpId: string): void {
    for (const connectionState of getConnectedStates()) {
      const client = connectionState.findMcpClient(mcpId);
      if (client) {
        this.revokeClient(client.token);
      }
    }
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
