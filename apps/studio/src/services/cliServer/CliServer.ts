import { RpcServer } from "@/lib/rpc";
import { CliError, type MethodName } from "@/cli/protocol";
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
  listOpenConnectionsParamsSchema,
} from "./methods/listOpenConnections";
import { listSchemas, listSchemasParamsSchema } from "./methods/listSchemas";
import { listTables, listTablesParamsSchema } from "./methods/listTables";
import { listViews, listViewsParamsSchema } from "./methods/listViews";
import {
  listMaterializedViews,
  listMaterializedViewsParamsSchema,
} from "./methods/listMaterializedViews";
import { listRoutines, listRoutinesParamsSchema } from "./methods/listRoutines";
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
import { listTabs, listTabsParamsSchema } from "./methods/listTabs";
import { getTab, getTabParamsSchema } from "./methods/getTab";
import { openTableTab, openTableTabParamsSchema } from "./methods/openTableTab";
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
import {
  getSavedQuery,
  getSavedQueryParamsSchema,
} from "./methods/getSavedQuery";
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
import { FavoriteQuery } from "@/common/appdb/models/favorite_query";
import { checkQuery } from "./checkQuery";
import { buildEndedEntry, buildStartedEntry } from "./auditLog";
import { redactMessage } from "@/lib/log/redact";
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
    this.provideDependencies = this.provideDependencies.bind(this);
  }

  initialize(): void {
    this.on("onRequest", this.provideDependencies);
    this.on("onRequest", this.identifyClient);
    this.on("onRequest", this.provideCheckQuery);
    this.on("onRequest", this.logActivityStarted);
    this.on("afterRequest", this.logActivityEnded);
    this.on("beforeValidation", this.validateRequest);
    this.on("beforeValidation", this.requirePermission);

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
    this.addMethod("requestAccess", requestAccess, {
      paramsSchema: requestAccessParamsSchema,
    });
    this.addMethod("revokeToken", revokeToken, {
      paramsSchema: revokeTokenParamsSchema,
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

    if (token == null && !TOKENLESS_METHODS.includes(method)) {
      throw new CliError(
        "NOT_APPROVED",
        "A token is needed. Request access, approve it in Beekeeper Studio, " +
          "then pass the token.",
      );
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
        `This client is not allowed to ${PERMISSION_LABELS[method]} on this connection. ` +
          "Access is chosen when the client is approved. To change it, revoke this client " +
          "in Beekeeper Studio (CLI icon at the bottom left), " +
          "then request access again.",
      );
    }
  }
}
