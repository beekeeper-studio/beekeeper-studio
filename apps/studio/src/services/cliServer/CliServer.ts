import { RpcServer, isErrorResponse } from "@beekeeperstudio/rpc";
import { describeAccess, limitQuery, type ApprovedAccess } from "./mcpHelpers";
import {
  CliError,
  QUERY_ACCESS_EXECUTION_TYPES,
  WRITE_EXECUTION_TYPES,
  type Access,
  type ApprovalRequester,
  type RequestAccessParams,
  type RequestAccessResult,
  type OpenConnection,
  type RevokeTokenParams,
} from "@beekeeperstudio/client";
import { tools } from "@/cli/mcpTools";
import {
} from "@/cli/params";
import type { JSONRPCResponse } from "json-rpc-2.0";
import { getConnectedStates, state } from "@/handlers/handlerState";
import type { AccessKey, CliRequestContext } from "./types";
import { requestAccessParamsSchema } from "./methods/requestAccess";
import { revokeTokenParamsSchema } from "./methods/revokeToken";
import {
  requestAccess,
  requestAccessParamsSchema,
} from "./methods/requestAccess";
import { revokeToken, revokeTokenParamsSchema } from "./methods/revokeToken";
import {
  listOpenConnections,
  listOpenConnectionsParamsSchema,
} from "./methods/listOpenConnections";
import { listSchemas, listSchemasParamsSchema } from "./methods/listSchemas";
import { listTables, listTablesParamsSchema } from "./methods/listTables";
import { listViews, listViewsParamsSchema } from "./methods/listViews";
import { listMaterializedViews, listMaterializedViewsParamsSchema } from "./methods/listMaterializedViews";
import { listRoutines, listRoutinesParamsSchema } from "./methods/listRoutines";
import {
  listTableColumns,
  listTableColumnsParamsSchema,
} from "./methods/listTableColumns";
import {
  getTableKeys,
  getTableKeysParamsSchema,
} from "./methods/getTableKeys";
import {
  listTableIndexes,
  listTableIndexesParamsSchema,
} from "./methods/listTableIndexes";
import {
  listTableTriggers,
  listTableTriggersParamsSchema,
} from "./methods/listTableTriggers";
import {
  executeQuery,
  executeQueryParamsSchema,
} from "./methods/executeQuery";
import { openTab, openTabParamsSchema } from "./methods/openTab";
import { switchTab, switchTabParamsSchema } from "./methods/switchTab";
import {
  listSavedQueries,
  listSavedQueriesParamsSchema,
} from "./methods/listSavedQueries";
import {
  getSavedQuery,
  getSavedQueryParamsSchema,
} from "./methods/getSavedQuery";
import { listTabs, listTabsParamsSchema } from "./methods/listTabs";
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
import { runQueryTab, runQueryTabParamsSchema } from "./methods/runQueryTab";
import { closeTab, closeTabParamsSchema } from "./methods/closeTab";
import {
  getQueryTabResult,
  getQueryTabResultParamsSchema,
} from "./methods/getQueryTabResult";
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
import { CHANGE_ACCESS_HINTS, approvedConnection, presetOf } from "./helpers";
import { FavoriteQuery } from "@/common/appdb/models/favorite_query";
import { QueryPermissionChecker } from "@/lib/db/sql_tools";
import { buildEndedEntry, buildStartedEntry, hashToken } from "./auditLog";
import { redactMessage } from "@/lib/log/redact";
import type {
  CliClientSnapshot,
  CliServerOptions,
  PendingClient,
} from "./types";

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

function normalizeClientName(raw: unknown): string {
  const name = typeof raw === "string" ? raw.trim().slice(0, 100) : "";
  return name || "Unknown client";
}

/** The socket server for bks. Refuses every call while the CLI is switched off, so bks can say so instead of finding nothing to talk to. */
export class CliServer extends RpcServer {
  private readonly bksConfig: CliServerOptions["bksConfig"];

  readonly pendingClients = new Map<string, PendingClient>();

  constructor(options: CliServerOptions) {
    super(options.port, options);

    this.bksConfig = options.bksConfig;
    this.logActivityStarted = this.logActivityStarted.bind(this);
    this.logActivityEnded = this.logActivityEnded.bind(this);
    this.authorizeRequest = this.authorizeRequest.bind(this);
    this.requestAccess = this.requestAccess.bind(this);
    this.revokeToken = this.revokeToken.bind(this);
    this.revokeMcpClient = this.revokeMcpClient.bind(this);
  }

  initialize(): void {
    this.on("onRequest", this.provideDependencies);
    this.on("onRequest", this.identifyClient);
    this.on("onRequest", this.logActivityStarted);
    this.on("beforeValidation", this.authorizeRequest);
    this.on("beforeValidation", this.requirePermission);
    this.on("afterRequest", this.logActivityEnded);
    this.on("afterRequest", this.limitMcpResult);
    this.on("mcpClosed", this.revokeMcpClient);

    this.addMethod("listOpenConnections", listOpenConnections, {
      paramsSchema: listOpenConnectionsParamsSchema,
      mcpTool: tools.listOpenConnections,
    });
    this.addMethod("listSchemas", listSchemas, {
      paramsSchema: listSchemasParamsSchema,
      mcpTool: tools.listSchemas,
    });
    this.addMethod("listTables", listTables, {
      paramsSchema: listTablesParamsSchema,
      mcpTool: tools.listTables,
    });
    this.addMethod("listViews", listViews, {
      paramsSchema: listViewsParamsSchema,
      mcpTool: tools.listViews,
    });
    this.addMethod("listMaterializedViews", listMaterializedViews, {
      paramsSchema: listMaterializedViewsParamsSchema,
      mcpTool: tools.listMaterializedViews,
    });
    this.addMethod("listRoutines", listRoutines, {
      paramsSchema: listRoutinesParamsSchema,
      mcpTool: tools.listRoutines,
    });
    this.addMethod("listTableColumns", listTableColumns, {
      paramsSchema: listTableColumnsParamsSchema,
      mcpTool: tools.listTableColumns,
    });
    this.addMethod("getTableKeys", getTableKeys, {
      paramsSchema: getTableKeysParamsSchema,
      mcpTool: tools.getTableKeys,
    });
    this.addMethod("listTableIndexes", listTableIndexes, {
      paramsSchema: listTableIndexesParamsSchema,
      mcpTool: tools.listTableIndexes,
    });
    this.addMethod("listTableTriggers", listTableTriggers, {
      paramsSchema: listTableTriggersParamsSchema,
      mcpTool: tools.listTableTriggers,
    });
    this.addMethod("executeQuery", executeQuery, {
      paramsSchema: executeQueryParamsSchema,
      mcpTool: tools.executeQuery,
    });
    this.addMethod("openTab", openTab, {
      paramsSchema: openTabParamsSchema,
      mcpTool: tools.openTab,
    });
    this.addMethod("switchTab", switchTab, {
      paramsSchema: switchTabParamsSchema,
      mcpTool: tools.switchTab,
    });
    this.addMethod("listTabs", listTabs, {
      paramsSchema: listTabsParamsSchema,
      mcpTool: tools.listTabs,
    });
    this.addMethod("getTab", getTab, {
      paramsSchema: getTabParamsSchema,
      mcpTool: tools.getTab,
    });
    this.addMethod("openTableTab", openTableTab, {
      paramsSchema: openTableTabParamsSchema,
      mcpTool: tools.openTableTab,
    });
    this.addMethod("openTableStructureTab", openTableStructureTab, {
      paramsSchema: openTableStructureTabParamsSchema,
      mcpTool: tools.openTableStructureTab,
    });
    this.addMethod("openSavedQueryTab", openSavedQueryTab, {
      paramsSchema: openSavedQueryTabParamsSchema,
      mcpTool: tools.openSavedQueryTab,
    });
    this.addMethod("updateTab", updateTab, {
      paramsSchema: updateTabParamsSchema,
      mcpTool: tools.updateTab,
    });
    this.addMethod("runQueryTab", runQueryTab, {
      paramsSchema: runQueryTabParamsSchema,
      mcpTool: tools.runQueryTab,
    });
    this.addMethod("closeTab", closeTab, {
      paramsSchema: closeTabParamsSchema,
      mcpTool: tools.closeTab,
    });
    this.addMethod("getQueryTabResult", getQueryTabResult, {
      paramsSchema: getQueryTabResultParamsSchema,
      mcpTool: tools.getQueryTabResult,
    });
    this.addMethod("getTableTabData", getTableTabData, {
      paramsSchema: getTableTabDataParamsSchema,
      mcpTool: tools.getTableTabData,
    });
    this.addMethod("listSavedQueries", listSavedQueries, {
      paramsSchema: listSavedQueriesParamsSchema,
      mcpTool: tools.listSavedQueries,
    });
    this.addMethod("getSavedQuery", getSavedQuery, {
      paramsSchema: getSavedQueryParamsSchema,
      mcpTool: tools.getSavedQuery,
    });
    this.addMethod("createSavedQuery", createSavedQuery, {
      paramsSchema: createSavedQueryParamsSchema,
      mcpTool: tools.createSavedQuery,
    });
    this.addMethod("updateSavedQuery", updateSavedQuery, {
      paramsSchema: updateSavedQueryParamsSchema,
      mcpTool: tools.updateSavedQuery,
    });
    this.addMethod("deleteSavedQuery", deleteSavedQuery, {
      paramsSchema: deleteSavedQueryParamsSchema,
      mcpTool: tools.deleteSavedQuery,
    });
    this.addMethod("requestAccess", this.requestAccess, {
      paramsSchema: requestAccessParamsSchema,
      mcpTool: tools.requestAccess,
    });
    this.addMethod("revokeToken", this.revokeToken, {
      paramsSchema: revokeTokenParamsSchema,
      mcpTool: tools.revokeToken,
    });
  }

  private async authorizeRequest(params: unknown, context: CliRequestContext) {
    if (this.bksConfig.cliSystem.disabled) {
      throw new CliError(
        "CLI_DISABLED",
        "The CLI is switched off in Beekeeper Studio. To turn on Enable CLI, " +
          "click the CLI icon at the bottom left, or open Settings > MCP / CLI.",
      );
    }

    if (
      context.mcp &&
      !context.client &&
      this.paramsSchemas.get(context.request.method)?.shape.token
    ) {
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

    if (params?.["token"] != null && !context.client) {
      throw new CliError("INVALID_TOKEN", "The token is not valid.", {
        hint: "Run `bks request-access` to get a new token.",
      });
    }
  }

  private provideDependencies(context: CliRequestContext): void {
    context.appdb = { FavoriteQuery };
    context.connectedStates = getConnectedStates();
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
        context.queryPermissionChecker = new QueryPermissionChecker(
          context.state.connection.dialect,
          context.client.access,
        );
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
    context.queryPermissionChecker = new QueryPermissionChecker(
      context.state.connection.dialect,
      client.access,
    );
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

    if (!context.client) {
      return;
    }

    if (context.client.access[method] === "deny") {
      throw new CliError(
        "NOT_PERMITTED",
        `This client is not allowed to ${PERMISSION_LABELS[method]} on this connection.`,
        CHANGE_ACCESS_HINTS,
      );
    }
  }

  /** Makes a token for the client once the user approves it on a connection, and reports the approved access. An MCP client gets the access without a token. */
  private async requestAccess(
    params: RequestAccessParams,
    context: CliRequestContext,
  ): Promise<RequestAccessResult | ApprovedAccess> {
    const result = await listOpenConnections(
      {},
      { ...context, connectedStates: getConnectedStates() },
    );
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
        return describeAccess(selected, context.client.access);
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
    if (context.mcp) {
      return describeAccess(selected, access);
    }
    return {
      token,
      connection: approvedConnection(selected),
      preset: presetOf(access),
      access,
    };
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
