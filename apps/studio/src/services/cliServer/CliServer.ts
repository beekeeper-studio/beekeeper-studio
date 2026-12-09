import { FavoriteQuery } from "@/common/appdb/models/favorite_query";
import { getConnectedStates, state, State } from "@/handlers/handlerState";
import _ from "lodash";
import { BasicDatabaseClient } from "@/lib/db/clients/BasicDatabaseClient";
import { errorMessages as clientErrorMessages } from "@/lib/db/clients/utils";
import {
  CancelableQuery,
  DatabaseEntity,
  ExtendedTableColumn,
  NgQueryResult,
  TableColumn,
  TableProperties,
} from "@/lib/db/models";
import { uniqueColumnNames } from "@/common/utils";
import rawLog from "@bksLogger";
import {
  QUERY_ACCESS_EXECUTION_TYPES,
  Access,
  ActionAnswer,
  ActionRequest,
  Permission,
  QueryAccessKey,
  OpenConnection,
  SavedQuery,
  SavedQuerySummary,
  CreateSavedQueryParams,
  SavedQueriesParams,
  SavedQueriesResult,
  SavedQueryParams,
  SavedQueryResult,
  UpdateSavedQueryParams,
  ENTITY_TYPES,
  TAB_TYPES,
  Entity,
  EntityType,
  Column,
  BinaryValue,
  StatementResult,
  MAX_QUERY_ROWS,
  CliError,
  ConnectionsParams,
  ConnectionsResult,
  OpenTabParams,
  OpenTabResult,
  EntitiesParams,
  EntitiesResult,
  QueryParams,
  QueryResult,
  SchemasParams,
  SchemasResult,
  StructureParams,
  StructureResult,
  SwitchTabParams,
  ApprovalRequester,
  RequestAccessParams,
  RequestAccessResult,
  RevokeTokenParams,
  WRITE_EXECUTION_TYPES,
} from "@beekeeperstudio/rpc";
import type {
  AccessKey,
  CliRequestContext,
  CliServerOptions,
  PendingClient,
  TokenInfo,
} from "./types";
import { RpcServer } from "@beekeeperstudio/rpc/internal";
import type {
  OpenTabParams as RendererOpenTabParams,
  RendererMethods,
} from "@/lib/utility/RendererMethods";
import type { ExecutionType } from "sql-query-identifier";
import {
  QueryPermissionChecker,
  QueryPermissionError,
} from "@/lib/db/sql_tools";

const EXCERPT_LENGTH = 250;

const READ_ONLY_HINT =
  "The connection is in read only mode, so only statements that read data run. " +
  "Turn read only mode off in the connection settings to allow writes.";

const CHANGE_ACCESS_HINT =
  "Access is chosen when the client is approved. To change it, revoke this client " +
  "in Beekeeper Studio (CLI icon at the bottom left), then run `bks request-access` again.";

const log = rawLog.scope("UtilityApi");

function logCancelFailure(error: unknown): void {
  log.warn("Could not cancel a CLI query", error);
}

/** Cancelling is best effort: the request is already being abandoned. */
function cancelQuery(query: CancelableQuery): void {
  query.cancel().catch(logCancelFailure);
}

const PERMISSION_LABELS: Record<AccessKey, string> = {
  entitiesRead: "read entities",
  columnsRead: "read table columns",
  relationsRead: "read table relations",
  openTabs: "open tabs",
  savedQueriesRead: "read saved queries",
  savedQueriesWrite: "write saved queries",
};

function executionTypesWith(
  access: Access,
  permission: Permission,
): ExecutionType[] {
  const keys = Object.keys(QUERY_ACCESS_EXECUTION_TYPES) as QueryAccessKey[];
  return keys
    .filter((key) => access[key] === permission)
    .map((key) => QUERY_ACCESS_EXECUTION_TYPES[key]);
}

function toSavedQuerySummary(query: FavoriteQuery): SavedQuerySummary {
  return {
    id: query.id,
    title: query.title,
    excerpt: query.excerpt ?? "",
    folderId: query.queryFolderId ?? null,
    updatedAt: query.updatedAt ? new Date(query.updatedAt).toISOString() : null,
  };
}

function connectionDisplayName(state: State): string {
  const config = state.usedConfig;
  if (config?.name) {
    return config.name;
  }
  const type =
    config?.connectionType || state.connection?.connectionType || "database";
  const database = state.database || config?.defaultDatabase;
  // The host is a placeholder for file based databases; the path says it all.
  const location = state.dialectData?.localFile
    ? database
    : [config?.host, database].filter(Boolean).join("/");
  return location ? `${type} ${location}` : `${type} ${state.id.slice(0, 8)}`;
}

function schemaWarnings(state: State, schema: string | undefined): string[] {
  if (schema && state.dialectData?.disabledFeatures?.schema) {
    return ["This connection has no schemas, so --schema was ignored."];
  }
  return [];
}

/** Runs `fn`, turning a failure into a warning instead of failing the whole command. */
async function attempt<T>(
  label: string,
  warnings: string[],
  fn: () => Promise<T>,
): Promise<T | null> {
  try {
    return await fn();
  } catch (error) {
    warnings.push(`${label}: ${error?.message ?? error}`);
    return null;
  }
}

function toEntity(entity: DatabaseEntity, entityType: EntityType): Entity {
  return { schema: entity.schema || undefined, name: entity.name, entityType };
}

function toColumn(column: ExtendedTableColumn | TableColumn): Column {
  const extended = column as Partial<ExtendedTableColumn>;
  return _.omitBy(
    {
      name: column.columnName,
      dataType: column.dataType,
      nullable: extended.nullable,
      defaultValue: extended.defaultValue,
      primaryKey: extended.primaryKey,
      comment: extended.comment,
      ordinalPosition: extended.ordinalPosition,
      generated: extended.generated,
      array: extended.array,
      enumValues: extended.enumValues,
    },
    _.isUndefined,
  ) as Column;
}

/** Binary cells as hex; JSON would otherwise write a Buffer as an array of bytes. */
function cellValue(value: unknown): unknown {
  if (value instanceof ArrayBuffer) {
    return {
      type: "binary",
      encoding: "hex",
      data: Buffer.from(value).toString("hex"),
    } satisfies BinaryValue;
  }
  if (ArrayBuffer.isView(value)) {
    const buffer = Buffer.from(
      value.buffer,
      value.byteOffset,
      value.byteLength,
    );
    return {
      type: "binary",
      encoding: "hex",
      data: buffer.toString("hex"),
    } satisfies BinaryValue;
  }
  return value;
}

function formatQueryResult(result: NgQueryResult): StatementResult {
  const rows = result.rows || [];
  let fields = result.fields || [];
  if (fields.length === 0) {
    fields = Object.keys(rows[0] || {}).map((name) => ({ id: name, name }));
  }
  const columns = uniqueColumnNames(
    fields.map((field) => field.name ?? field.id),
  );

  const limited = rows.slice(0, MAX_QUERY_ROWS);
  const mapped = limited.map((row) => {
    const out: Record<string, unknown> = {};
    fields.forEach((field, index) => {
      out[columns[index]] = cellValue(
        Array.isArray(row) ? row[index] : row[field.id],
      );
    });
    return out;
  });

  const clientTruncated = !!result.truncated;
  return {
    command: result.command ?? null,
    columns,
    rows: mapped,
    rowCount: mapped.length,
    totalRowCount: clientTruncated
      ? (result.totalRowCount ?? rows.length)
      : rows.length,
    truncated: clientTruncated || rows.length > MAX_QUERY_ROWS,
    maxRows: MAX_QUERY_ROWS,
    affectedRows: result.affectedRows ?? null,
  };
}
const UNKNOWN_CLIENT_NAME = "Unknown client";

function normalizeClientName(raw: unknown): string {
  const name = typeof raw === "string" ? raw.trim().slice(0, 100) : "";
  return name || UNKNOWN_CLIENT_NAME;
}

/** The socket server for bks. Refuses every call while the CLI is switched off, so bks can say so instead of finding nothing to talk to. */
export class CliServer extends RpcServer {
  private readonly bksConfig: CliServerOptions["bksConfig"];
  private readonly tokens = new Map<string, TokenInfo>();
  readonly pendingClients = new Map<string, PendingClient>();

  constructor(options: CliServerOptions) {
    super(options.port);

    this.bksConfig = options.bksConfig;
    this.checkCall = this.checkCall.bind(this);
    this.requestAccess = this.requestAccess.bind(this);
    this.revokeToken = this.revokeToken.bind(this);
    this.getConnections = this.getConnections.bind(this);
    this.getSchemas = this.getSchemas.bind(this);
    this.getEntities = this.getEntities.bind(this);
    this.getTableStructure = this.getTableStructure.bind(this);
    this.runQuery = this.runQuery.bind(this);
    this.openTab = this.openTab.bind(this);
    this.switchTab = this.switchTab.bind(this);
    this.getSavedQueries = this.getSavedQueries.bind(this);
    this.getSavedQuery = this.getSavedQuery.bind(this);
    this.createSavedQuery = this.createSavedQuery.bind(this);
    this.updateSavedQuery = this.updateSavedQuery.bind(this);
  }

  initialize(): void {
    super.initialize();

    this.on("beforeCall", this.checkCall);

    this.register("getConnections", this.getConnections);
    this.register("getSchemas", this.getSchemas);
    this.register("getEntities", this.getEntities);
    this.register("getTableStructure", this.getTableStructure);
    this.register("runQuery", this.runQuery);
    this.register("openTab", this.openTab);
    this.register("switchTab", this.switchTab);
    this.register("getSavedQueries", this.getSavedQueries);
    this.register("getSavedQuery", this.getSavedQuery);
    this.register("createSavedQuery", this.createSavedQuery);
    this.register("updateSavedQuery", this.updateSavedQuery);
    this.register("requestAccess", this.requestAccess);
    this.register("revokeToken", this.revokeToken);
  }

  /** Refuses calls while the CLI is off or with a token this server didn't make. */
  private checkCall(args: unknown, context: CliRequestContext): void {
    if (this.bksConfig.cliSystem.disabled) {
      throw new CliError(
        "CLI_DISABLED",
        "The CLI is switched off in Beekeeper Studio.",
        {
          hint: "Turn on Enable CLI in Beekeeper Studio: click the CLI icon at the bottom left, or open File > Config > CLI.",
        },
      );
    }

    const token = (args as { token?: string } | null)?.token;
    if (token != null && !this.tokens.has(token)) {
      throw new CliError("INVALID_TOKEN", "The token is not valid.", {
        hint: "Run `bks request-access` to get a new token.",
      });
    }

    context.tokenInfo = this.tokens.get(token);
  }

  /** Makes a token for the client once the user approves it on a connection. */
  async requestAccess(
    params: RequestAccessParams,
    context: CliRequestContext,
  ): Promise<RequestAccessResult> {
    const random = crypto.randomUUID();
    const token = `bks_${random}`;
    const clientName =
      typeof params.clientName === "string" ? params.clientName : "";
    const tokenInfo: TokenInfo = { token, clientName, connectionId: null };
    tokenInfo.connectionId = await this.approveToken(params, {
      ...context,
      tokenInfo,
    });
    this.tokens.set(token, tokenInfo);
    return { token };
  }

  /** Forgets the token, so later requests carrying it fail with INVALID_TOKEN. */
  async revokeToken(params: RevokeTokenParams): Promise<void> {
    this.tokens.delete(params.token);
    this.revokeClient(params.token);
  }

  /** Asks the user to approve the new token on a connection. */
  private async approveToken(
    params: RequestAccessParams,
    context: CliRequestContext,
  ): Promise<string> {
    const selected = await selectConnection(params.connection);
    const connectionState = state(selected.id);

    const pending = this.pendingClients.get(selected.id);
    if (pending && pending.token !== context.tokenInfo?.token) {
      throw new CliError(
        "APPROVAL_PENDING",
        `${pending.name} is already waiting for approval on "${selected.name}".`,
        {
          hint: "Run `bks request-access` again once that request is answered.",
        },
      );
    }

    const clientName = pending?.name ?? normalizeClientName(context.tokenInfo?.clientName);
    // Asking again while the dialog is open waits for the same answer instead of opening another.
    const access = await (pending?.answer ??
      this.askForAccess(
        connectionState,
        selected,
        {
          token: context.tokenInfo?.token,
          clientName,
          connectionName: selected.name,
          readOnlyMode: selected.readOnlyMode,
        },
        context.signal,
      ));

    if (!access) {
      throw new CliError(
        "APPROVAL_DENIED",
        `Approval for "${selected.name}" was denied for ${clientName}.`,
        {
          hint: "Run `bks request-access` again to ask again.",
        },
      );
    }
    return selected.id;
  }

  /** Shows the approval dialog and grants what the user picks. Null when denied. */
  private askForAccess(
    connectionState: State,
    selected: OpenConnection,
    requester: ApprovalRequester,
    signal?: AbortSignal,
  ): Promise<Access | null> {
    const answer = (async () => {
      try {
        const reply = await this.askRendererForAccess(
          connectionState,
          requester,
          signal,
        );
        return reply ? this.grantApproval(selected, requester, reply) : null;
      } finally {
        this.pendingClients.delete(selected.id);
      }
    })();
    this.pendingClients.set(selected.id, {
      token: requester.token,
      name: requester.clientName,
      answer,
    });
    return answer;
  }

  /** Shows the approval dialog in the connection's window. Resolves false when the user denies. */
  protected async askRendererForAccess(
    connectionState: State,
    request: ApprovalRequester,
    signal?: AbortSignal,
  ): Promise<Access | false> {
    try {
      return await askRenderer(
        connectionState,
        "cli/requestAccess",
        { ...request },
        signal,
      );
    } catch (error) {
      if (signal?.aborted || error.code === "APPROVAL_DENIED") {
        return false;
      }
      throw error;
    }
  }

  /** Removes the client's approval on every connection. */
  revokeClient(token: string): void {
    for (const connectionState of getConnectedStates()) {
      const remaining = connectionState.approvedCliClients.filter(
        (client) => client.token !== token,
      );
      if (remaining.length !== connectionState.approvedCliClients.length) {
        connectionState.approvedCliClients = remaining;
        connectionState.port?.postMessage({
          type: "cli/grantsChanged",
          input: {},
        });
      }
    }
  }

  private grantApproval(
    selected: OpenConnection,
    requester: ApprovalRequester,
    answer: Access,
  ): Access {
    const connectionState = state(selected.id);
    const access: Access = { ...answer };
    _.map(QUERY_ACCESS_EXECUTION_TYPES, (type, key) => {
      if (selected.readOnlyMode && WRITE_EXECUTION_TYPES.includes(type)) {
        access[key] = "deny";
      }
    });
    connectionState.approvedCliClients.push({
      token: requester.token,
      name: requester.clientName,
      connectionId: selected.id,
      access,
      approvedAt: Date.now(),
    });
    connectionState.port?.postMessage({ type: "cli/grantsChanged", input: {} });
    return access;
  }

  async getConnections(
    _params: ConnectionsParams,
  ): Promise<ConnectionsResult> {
    return listConnections();
  }

  async getSchemas(
    _params: SchemasParams,
    context: CliRequestContext,
  ): Promise<SchemasResult> {
    const state = await this.findActiveState(context);
    await this.require(state, context, "entitiesRead");
    const schemas = await state.connection.listSchemas();
    return { schemas: schemas || [] };
  }

  async getEntities(
    params: EntitiesParams,
    context: CliRequestContext,
  ): Promise<EntitiesResult> {
    for (const type of params.entityTypes || []) {
      if (!(ENTITY_TYPES as readonly string[]).includes(type)) {
        throw new CliError("USAGE", `Unknown entity type "${type}".`, {
          hint: `Entity types: ${ENTITY_TYPES.join(", ")}.`,
        });
      }
    }
    const state = await this.findActiveState(context);
    await this.require(state, context, "entitiesRead");
    const warnings: string[] = schemaWarnings(state, params.schema);
    const types = params.entityTypes || [...ENTITY_TYPES];
    const filter = { schema: params.schema ?? null };
    const all: Entity[] = [];
    if (types.includes("table")) {
      const tables = await attempt("Could not list tables", warnings, () =>
        this.listTables(state.connection, filter),
      );
      if (tables) {
        all.push(...tables);
      }
    }
    if (types.includes("view")) {
      const views = await attempt("Could not list views", warnings, () =>
        this.listViews(state.connection, filter),
      );
      if (views) {
        all.push(...views);
      }
    }
    if (types.includes("materialized-view")) {
      const materializedViews = await attempt(
        "Could not list materialized-views",
        warnings,
        () => this.listMaterializedViews(state.connection, filter),
      );
      if (materializedViews) {
        all.push(...materializedViews);
      }
    }
    if (types.includes("routine")) {
      const routines = await attempt("Could not list routines", warnings, () =>
        this.listRoutines(state.connection, filter),
      );
      if (routines) {
        all.push(...routines);
      }
    }
    // Not every state.connection honours filter.schema, so filter here as well. Entities
    // without a schema (sqlite, mysql) are kept.
    const entities = params.schema
      ? all.filter((e) => !e.schema || e.schema === params.schema)
      : all;
    return { schema: params.schema || undefined, entities, warnings };
  }

  async getTableStructure(
    params: StructureParams,
    context: CliRequestContext,
  ): Promise<StructureResult> {
    const state = await this.findActiveState(context);
    await this.require(state, context, "entitiesRead");
    if (!params.name) {
      throw new CliError(
        "USAGE",
        "structure needs the name of a table or view.",
      );
    }
    const found = await this.findEntity(
      state.connection,
      params.name,
      params.schema,
    );
    const entity = found.entity;
    const warnings = [
      ...schemaWarnings(state, params.schema),
      ...found.warnings,
    ];
    const target = entity.schema ?? undefined;

    const columnsRead = await this.isAllowed(state, context, "columnsRead");
    const relationsRead = await this.isAllowed(state, context, "relationsRead");

    let rawColumns = [];
    if (columnsRead) {
      rawColumns =
        (await attempt("Could not list columns", warnings, () =>
          entity.entityType === "materialized-view"
            ? state.connection.listMaterializedViewColumns(entity.name, target)
            : state.connection.listTableColumns(entity.name, target),
        )) || [];
    }
    const columns = rawColumns.map(toColumn);

    let primaryKeys: string[] = [];
    let properties: TableProperties | null = null;
    if (entity.entityType === "table" && columnsRead) {
      const keys = await attempt("Could not read primary keys", warnings, () =>
        state.connection.getPrimaryKeys(entity.name, target),
      );
      primaryKeys = _.sortBy(keys || [], "position").map(
        (key) => key.columnName,
      );
      properties = await attempt(
        "Could not read table properties",
        warnings,
        () => state.connection.getTableProperties(entity.name, target),
      );
    }
    if (primaryKeys.length > 0) {
      for (const column of columns) {
        column.primaryKey = primaryKeys.includes(column.name);
      }
    }

    // The create script spells out every column and foreign key
    const createScript = await attempt(
      "Could not read the create script",
      warnings,
      async () => {
        if (!columnsRead || !relationsRead) {
          return null;
        }
        if (entity.entityType === "table") {
          return state.connection.getTableCreateScript(entity.name, target);
        }
        const lines =
          entity.entityType === "view"
            ? await state.connection.getViewCreateScript(entity.name, target)
            : await state.connection.getMaterializedViewCreateScript(
              entity.name,
              target,
            );
        return (lines || []).join("\n");
      },
    );

    return {
      schema: entity.schema,
      name: entity.name,
      entityType: entity.entityType,
      description: properties?.description ?? null,
      columns,
      primaryKeys,
      indexes: properties?.indexes ?? [],
      relations: relationsRead ? (properties?.relations ?? []) : [],
      triggers: properties?.triggers ?? [],
      partitions: properties?.partitions ?? [],
      size: properties?.size ?? null,
      indexSize: properties?.indexSize ?? null,
      owner: properties?.owner ?? null,
      createdAt: properties?.createdAt ?? null,
      createScript: createScript || null,
      warnings,
    };
  }

  async runQuery(
    params: QueryParams,
    context: CliRequestContext,
  ): Promise<QueryResult> {
    if (!params.sql || !params.sql.trim()) {
      throw new CliError("USAGE", "No SQL was given to run.");
    }
    const state = await this.findActiveState(context);
    const access = state.approvedCliClients.find(
      (client) => client.token === context.tokenInfo.token,
    ).access;
    const allowed = executionTypesWith(access, "allow");
    const asked = executionTypesWith(access, "always-ask");
    // The user's own edit runs without checks, the same as in a query tab.
    let editedSql: string | undefined;
    try {
      const checker = new QueryPermissionChecker(state.connection.dialect, [
        ...allowed,
        ...asked,
      ]);
      checker.assert(params.sql);
    } catch (error) {
      if (error instanceof QueryPermissionError) {
        // A typo makes a statement unrecognisable, which reads like a permission problem otherwise.
        const unrecognised =
          error.needs.length === 1 && error.needs[0] === "UNKNOWN";
        const message = unrecognised
          ? "The SQL could not be recognised, and this client is not allowed to run unrecognised statements on this connection."
          : error.message;
        const hint = unrecognised
          ? `Check the SQL for typos first. If it is correct, it needs the "Queries: Unknown" permission. ${CHANGE_ACCESS_HINT}`
          : CHANGE_ACCESS_HINT;
        throw new CliError("NOT_PERMITTED", message, {
          hint,
          details: { statements: error.statements },
        });
      }
      throw error;
    }
    try {
      const checker = new QueryPermissionChecker(
        state.connection.dialect,
        allowed,
      );
      checker.assert(params.sql);
    } catch (error) {
      if (!(error instanceof QueryPermissionError)) {
        throw error;
      }
      const needs = error.needs.join(", ");
      const answer = await this.confirm(
        state,
        context,
        `run ${needs} statements`,
        params.sql,
      );
      editedSql = answer.editedSql;
    }
    const query = await state.connection.query(
      editedSql ?? params.sql,
      undefined,
    );
    const onAbort = cancelQuery.bind(null, query);
    context.signal?.addEventListener("abort", onAbort, { once: true });
    let results: NgQueryResult[];
    try {
      results = await query.execute();
    } catch (error) {
      const message: string = error?.message ?? String(error);
      if (message === clientErrorMessages.readOnly) {
        throw new CliError(
          "READ_ONLY",
          "This connection is in read only mode, so the statement was rejected.",
          {
            hint: READ_ONLY_HINT,
          },
        );
      }
      throw new CliError("QUERY_FAILED", message, {
        details: _.omitBy(
          {
            code: error?.code,
            detail: error?.detail,
            hint: error?.hint,
            position: error?.position,
          },
          _.isNil,
        ),
      });
    } finally {
      context.signal?.removeEventListener("abort", onAbort);
    }
    return {
      results: (results || []).map(formatQueryResult),
      editedSql,
    };
  }

  async openTab(
    params: OpenTabParams,
    context: CliRequestContext,
  ): Promise<OpenTabResult> {
    const tab = params.tab;
    if (!(TAB_TYPES as readonly string[]).includes(tab)) {
      throw new CliError("USAGE", `Unknown tab type "${tab}".`, {
        hint: `Tab types: ${TAB_TYPES.join(", ")}.`,
      });
    }
    const state = await this.findActiveState(context);
    await this.require(state, context, "openTabs");
    const request: RendererOpenTabParams = { tab, sql: params.sql };
    const tabId = await this.askRendererToCreateTab(state, request);
    return { tabId };
  }

  async switchTab(
    params: SwitchTabParams,
    context: CliRequestContext,
  ): Promise<void> {
    if (!params.tabId) {
      throw new CliError("USAGE", "switch-tab needs the id of a tab.");
    }
    const state = await this.findActiveState(context);
    await this.require(state, context, "openTabs");
    await this.askRendererToSwitchTab(state, params.tabId);
  }

  async getSavedQueries(
    _params: SavedQueriesParams,
    context: CliRequestContext,
  ): Promise<SavedQueriesResult> {
    const state = await this.findActiveState(context);
    await this.require(state, context, "savedQueriesRead");
    const queries = await FavoriteQuery.find({ order: { title: "ASC" } });
    return { savedQueries: queries.map(toSavedQuerySummary) };
  }

  async getSavedQuery(
    params: SavedQueryParams,
    context: CliRequestContext,
  ): Promise<SavedQueryResult> {
    const id = this.savedQueryId(params.id);
    const state = await this.findActiveState(context);
    await this.require(state, context, "savedQueriesRead");
    return { savedQuery: await this.loadSavedQuery(id) };
  }

  async createSavedQuery(
    params: CreateSavedQueryParams,
    context: CliRequestContext,
  ): Promise<SavedQueryResult> {
    const title = params.title?.trim();
    if (!title) {
      throw new CliError("USAGE", "A saved query needs a title.");
    }
    if (!params.text?.trim()) {
      throw new CliError("USAGE", "A saved query needs SQL text.");
    }
    const state = await this.findActiveState(context);
    await this.require(state, context, "savedQueriesWrite");
    const query = new FavoriteQuery().withProps({
      title,
      text: params.text,
      excerpt: params.text.slice(0, EXCERPT_LENGTH),
      database: state.database,
    });
    await query.save();
    this.notifySavedQueryChanged(state, query.id);
    return { savedQuery: await this.loadSavedQuery(query.id) };
  }

  async updateSavedQuery(
    params: UpdateSavedQueryParams,
    context: CliRequestContext,
  ): Promise<SavedQueryResult> {
    const id = this.savedQueryId(params.id);
    const title = params.title?.trim();
    if (params.title !== undefined && !title) {
      throw new CliError("USAGE", "A saved query title cannot be empty.");
    }
    if (params.text !== undefined && !params.text.trim()) {
      throw new CliError("USAGE", "A saved query cannot be emptied.");
    }
    if (title === undefined && params.text === undefined) {
      throw new CliError(
        "USAGE",
        "Nothing to update: pass a new title, new SQL, or both.",
      );
    }
    const state = await this.findActiveState(context);
    await this.require(state, context, "savedQueriesWrite");
    const query = await this.findSavedQuery(id);
    if (title !== undefined) {
      query.title = title;
    }
    if (params.text !== undefined) {
      query.text = params.text;
      query.excerpt = params.text.slice(0, EXCERPT_LENGTH);
    }
    await query.save();
    this.notifySavedQueryChanged(state, id);
    return { savedQuery: await this.loadSavedQuery(id) };
  }

  /** Shows the approval dialog, unless the client is already approved for the connection. */

  private savedQueryId(raw: unknown): number {
    const id = Number(raw);
    if (!Number.isInteger(id) || id < 1) {
      throw new CliError("USAGE", `"${raw}" is not a saved query id.`, {
        hint: "Run `bks saved-queries list` to see the ids.",
      });
    }
    return id;
  }

  private async findSavedQuery(id: number): Promise<FavoriteQuery> {
    // text is not selected by default.
    const query = await FavoriteQuery.createQueryBuilder("q")
      .addSelect("q.text")
      .where("q.id = :id", { id })
      .getOne();
    if (!query) {
      throw new CliError("NOT_FOUND", `No saved query with id ${id}.`, {
        hint: "Run `bks saved-queries list` to see the ids.",
      });
    }
    return query;
  }

  private async loadSavedQuery(id: number): Promise<SavedQuery> {
    const query = await this.findSavedQuery(id);
    return { ...toSavedQuerySummary(query), text: query.text };
  }

  /** Lets the window refresh its saved query list. */
  protected notifySavedQueryChanged(connectionState: State, id: number): void {
    connectionState.port?.postMessage({
      type: "cli/savedQueryChanged",
      input: { id },
    });
  }

  private async require(
    connectionState: State,
    context: CliRequestContext,
    key: AccessKey,
  ): Promise<void> {
    const permission = connectionState.approvedCliClients.find(
      (client) => client.token === context.tokenInfo.token,
    ).access[key];
    if (permission === "deny") {
      throw new CliError(
        "NOT_PERMITTED",
        `This client is not allowed to ${PERMISSION_LABELS[key]} on this connection.`,
        { hint: CHANGE_ACCESS_HINT },
      );
    }
    if (permission === "always-ask") {
      await this.confirm(connectionState, context, PERMISSION_LABELS[key]);
    }
  }

  /** Like require, but resolves false instead of throwing when not allowed. */
  private async isAllowed(
    connectionState: State,
    context: CliRequestContext,
    key: AccessKey,
  ): Promise<boolean> {
    const permission = connectionState.approvedCliClients.find(
      (client) => client.token === context.tokenInfo.token,
    ).access[key];
    if (permission === "allow") {
      return true;
    }
    if (permission === "deny") {
      return false;
    }
    const request: ActionRequest = {
      clientName: connectionState.approvedCliClients.find(
        (client) => client.token === context.tokenInfo.token,
      ).name,
      connectionName: connectionDisplayName(connectionState),
      action: PERMISSION_LABELS[key],
    };
    const answer = await this.askRendererToConfirm(
      connectionState,
      request,
      context.signal,
    );
    return answer.allowed;
  }

  /** Asks the user to allow this one call. Throws when they deny it. */
  private async confirm(
    connectionState: State,
    context: CliRequestContext,
    action: string,
    sql?: string,
  ): Promise<ActionAnswer> {
    const request: ActionRequest = {
      clientName: connectionState.approvedCliClients.find(
        (client) => client.token === context.tokenInfo.token,
      ).name,
      connectionName: connectionDisplayName(connectionState),
      action,
      sql,
    };
    const answer = await this.askRendererToConfirm(
      connectionState,
      request,
      context.signal,
    );
    if (!answer.allowed) {
      throw new CliError(
        "ACTION_DENIED",
        `The request to ${action} was denied in Beekeeper Studio.`,
      );
    }
    return answer;
  }

  /** Answers not allowed when the user denies or the request is cancelled. */
  protected async askRendererToConfirm(
    connectionState: State,
    request: ActionRequest,
    signal?: AbortSignal,
  ): Promise<ActionAnswer> {
    try {
      return await askRenderer(
        connectionState,
        "cli/confirmAction",
        { ...request },
        signal,
      );
    } catch (error) {
      if (signal?.aborted) {
        return { allowed: false };
      }
      throw error;
    }
  }

  protected async askRendererToCreateTab(
    connectionState: State,
    request: RendererOpenTabParams,
  ): Promise<number> {
    return await askRenderer(connectionState, "cli/openTab", {
      ...request,
    });
  }

  protected async askRendererToSwitchTab(
    connectionState: State,
    tabId: number,
  ): Promise<void> {
    await askRenderer(connectionState, "cli/switchTab", { tabId });
  }

  /** Return a state that has opened a connection */
  private async findActiveState(context: CliRequestContext): Promise<State> {
    if (!context.tokenInfo) {
      throw new CliError(
        "NOT_APPROVED",
        "This command needs a token.",
        {
          hint: "Run `bks request-access`, approve it in Beekeeper Studio, then pass the token it prints with --token.",
        },
      );
    }
    const connectionState = state(context.tokenInfo.connectionId);
    if (
      !connectionState?.connection ||
      !connectionState.approvedCliClients.some(
        (client) => client.token === context.tokenInfo.token,
      )
    ) {
      throw new CliError(
        "CONNECTION_CLOSED",
        "The connection this token was approved for is no longer open.",
        {
          hint: "Run `bks request-access` again for an open connection.",
        },
      );
    }
    return connectionState;
  }

  private async listTables(
    client: BasicDatabaseClient,
    filter: { schema: string | null },
  ): Promise<Entity[]> {
    const tables = await client.listTables(filter);
    return tables.map((t) => toEntity(t, "table"));
  }

  private async listViews(
    client: BasicDatabaseClient,
    filter: { schema: string | null },
  ): Promise<Entity[]> {
    const views = await client.listViews(filter);
    return views.map((v) => toEntity(v, "view"));
  }

  private async listMaterializedViews(
    client: BasicDatabaseClient,
    filter: { schema: string | null },
  ): Promise<Entity[]> {
    const materializedViews = await client.listMaterializedViews(filter);
    return materializedViews.map((v) => toEntity(v, "materialized-view"));
  }

  private async listRoutines(
    client: BasicDatabaseClient,
    filter: { schema: string | null },
  ): Promise<Entity[]> {
    const routines = await client.listRoutines(filter);
    return routines.map((r) => ({
      ...toEntity(r, "routine"),
      routineType: r.type,
      returnType: r.returnType,
    }));
  }

  private async findEntity(
    client: BasicDatabaseClient<any, any>,
    name: string,
    schema: string | undefined,
  ): Promise<{ entity: Entity; warnings: string[] }> {
    const warnings: string[] = [];
    const filter = { schema: schema ?? null };
    const loaded: Entity[] = [];
    const tables = await attempt("Could not list tables", warnings, () =>
      this.listTables(client, filter),
    );
    if (tables) {
      loaded.push(...tables);
    }
    const views = await attempt("Could not list views", warnings, () =>
      this.listViews(client, filter),
    );
    if (views) {
      loaded.push(...views);
    }
    const materializedViews = await attempt(
      "Could not list materialized-views",
      warnings,
      () => this.listMaterializedViews(client, filter),
    );
    if (materializedViews) {
      loaded.push(...materializedViews);
    }
    // Not every client honours filter.schema, so filter here as well. Entities
    // without a schema (sqlite, mysql) are kept.
    const all = schema
      ? loaded.filter((e) => !e.schema || e.schema === schema)
      : loaded;

    let matches = all.filter((e) => e.name === name);
    if (matches.length === 0) {
      const lowered = name.toLowerCase();
      matches = all.filter((e) => e.name.toLowerCase() === lowered);
    }
    if (matches.length === 0) {
      const where = schema ? ` in schema "${schema}"` : "";
      throw new CliError(
        "NOT_FOUND",
        `No table or view named "${name}"${where}.`,
        {
          hint: "Run `bks entities` to see the available names.",
        },
      );
    }
    if (matches.length > 1) {
      const schemas = _.uniq(matches.map((e) => e.schema || "(none)"));
      throw new CliError(
        "AMBIGUOUS_ENTITY",
        `"${name}" exists in more than one schema: ${schemas.join(", ")}.`,
        { hint: "Pass --schema <schema> to pick one." },
      );
    }

    return { entity: matches[0], warnings };
  }
}

export function listConnections(): ConnectionsResult {
  const connections = getConnectedStates().map((connectionState) => {
    const connectionType =
      connectionState.usedConfig?.connectionType ||
      connectionState.connection?.connectionType ||
      null;
    // For a file based database this is a path on the user's machine.
    const defaultDatabase = connectionState.dialectData?.localFile
      ? undefined
      : connectionState.usedConfig?.defaultDatabase ||
      connectionState.database ||
      undefined;
    return {
      id: connectionState.id,
      name: connectionDisplayName(connectionState),
      connectionType,
      defaultDatabase,
      readOnlyMode: !!connectionState.usedConfig?.readOnlyMode,
    };
  });
  return { connections };
}

export async function selectConnection(
  nameOrId?: string,
): Promise<OpenConnection> {
  const result = listConnections();
  const all = result.connections;
  const details = { connections: all };

  if (all.length === 0) {
    throw new CliError(
      "NO_OPEN_CONNECTIONS",
      "No database connection is open in Beekeeper Studio.",
      {
        hint: "Connect to a database in the Beekeeper Studio app, then run the command again.",
      },
    );
  }

  if (nameOrId) {
    const needle = nameOrId.trim().toLowerCase();
    const matches = all.filter(
      (item) =>
        item.id === nameOrId.trim() || item.name.toLowerCase() === needle,
    );
    if (matches.length === 0) {
      throw new CliError(
        "UNKNOWN_CONNECTION",
        `No open connection is named "${nameOrId}".`,
        {
          hint: "Pass --connection with the exact name or id of one of the open connections below.",
          details,
        },
      );
    }
    if (matches.length > 1) {
      throw new CliError(
        "AMBIGUOUS_CONNECTION",
        `${matches.length} open connections are named "${nameOrId}".`,
        {
          hint: "Pass --connection with the id of one of the open connections below.",
          details,
        },
      );
    }
    return matches[0];
  }

  if (all.length === 1) {
    return all[0];
  }
  throw new CliError(
    "AMBIGUOUS_CONNECTION",
    `${all.length} connections are open.`,
    {
      hint: "Pass --connection with the name or id of one of the open connections below.",
      details,
    },
  );
}

/** Calls a handler the renderer registered, see UtilityConnection.register. */
export async function askRenderer<K extends keyof RendererMethods>(
  connectionState: State,
  name: K,
  args: Parameters<RendererMethods[K]>[0],
  signal?: AbortSignal,
): Promise<Awaited<ReturnType<RendererMethods[K]>>> {
  const client = connectionState?.rendererClient;
  if (!client) {
    throw new CliError(
      "INTERNAL",
      "The window that owns this connection is not reachable.",
    );
  }
  const closed = connectionState.cliRequestsAbort.signal;
  const connectionName = connectionDisplayName(connectionState);
  try {
    return await client.request(name, args, {
      signal: signal ? AbortSignal.any([signal, closed]) : closed,
    });
  } catch (error) {
    if (closed.aborted) {
      throw new CliError(
        "CONNECTION_CLOSED",
        `The connection "${connectionName}" was closed in Beekeeper Studio before the request was answered.`,
        {
          hint: "Connect again in Beekeeper Studio, then run the command again.",
        },
      );
    }
    // The window cancels what it was asked when it closes, which is not the client giving up.
    if (error.name === "CancelError" && !signal?.aborted) {
      throw new CliError("APP_CLOSED", error.message, {
        hint: "Run the command again once Beekeeper Studio is open and connected.",
      });
    }
    const code = error.code ?? "INTERNAL";
    throw new CliError(code, error.message);
  }
}
