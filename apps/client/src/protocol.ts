import { JSONRPCErrorException } from "json-rpc-2.0";
import type { ExecutionType } from "sql-query-identifier";

export const METHODS = [
  "listOpenConnections",
  "listSchemas",
  "listTables",
  "listViews",
  "listMaterializedViews",
  "listRoutines",
  "listTableColumns",
  "getTableKeys",
  "listTableIndexes",
  "listTableTriggers",
  "executeQuery",
  "openTab",
  "switchTab",
  "listTabs",
  "getTab",
  "openTableTab",
  "openTableStructureTab",
  "openSavedQueryTab",
  "updateTab",
  "runQueryTab",
  "closeTab",
  "getQueryTabResult",
  "getTableTabData",
  "listSavedQueries",
  "getSavedQuery",
  "createSavedQuery",
  "updateSavedQuery",
  "deleteSavedQuery",
  "requestAccess",
  "revokeToken",
] as const;

export type MethodName = (typeof METHODS)[number];

export const ENTITY_TYPES = [
  "table",
  "view",
  "materialized-view",
  "routine",
] as const;

export type EntityType = (typeof ENTITY_TYPES)[number];

export const TAB_TYPES = ["query"] as const;

export type TabType = (typeof TAB_TYPES)[number];

/** The operators a table tab's filter builder offers. */
export const TABLE_FILTER_TYPES = [
  "=",
  "!=",
  "like",
  "not like",
  "ilike",
  "not ilike",
  "<",
  "<=",
  ">",
  ">=",
  "in",
  "not in",
  "is",
  "is not",
] as const;

export type TableFilterType = (typeof TABLE_FILTER_TYPES)[number];

/** One row of a table tab's filter builder. */
export interface TableFilter {
  field: string;
  type: TableFilterType;
  /** A list for "in" and "not in". Left out for "is" and "is not" (null checks). */
  value?: string | string[];
  /** How this row joins the one before it. Defaults to AND. */
  op?: "AND" | "OR";
}

/** Builder rows, or a raw condition such as `name like 'A%'`. */
export type TableFilterInput = string | TableFilter[];

/**
 * Every execution type the approval form offers. Transaction control (BEGIN,
 * COMMIT, ROLLBACK) needs none, so it is not listed.
 */
export const EXECUTION_TYPES: readonly ExecutionType[] = [
  "LISTING",
  "INFORMATION",
  "MODIFICATION",
  "ANON_BLOCK",
  "UNKNOWN",
];

/** The execution types that can change data or schema; a read only connection never grants them. */
export const WRITE_EXECUTION_TYPES: readonly ExecutionType[] = [
  "MODIFICATION",
  "ANON_BLOCK",
  "UNKNOWN",
];

export type Permission = "allow" | "deny";

/** Queries can also wait for the user to confirm each run. */
export type QueryPermission = "allow" | "always-ask" | "deny";

/** The Access keys that hold one permission per query execution type. */
export type QueryAccessKey =
  | "executeQueryListing"
  | "executeQueryInformation"
  | "executeQueryModification"
  | "executeQueryAnonBlock"
  | "executeQueryUnknown";

export const QUERY_ACCESS_EXECUTION_TYPES: Record<
  QueryAccessKey,
  ExecutionType
> = {
  executeQueryListing: "LISTING",
  executeQueryInformation: "INFORMATION",
  executeQueryModification: "MODIFICATION",
  executeQueryAnonBlock: "ANON_BLOCK",
  executeQueryUnknown: "UNKNOWN",
};

/** What the user approved a client to do on one connection. */
export interface Access {
  listSchemas: Permission;
  listTables: Permission;
  listViews: Permission;
  listMaterializedViews: Permission;
  listRoutines: Permission;
  listTableColumns: Permission;
  getTableKeys: Permission;
  listTableIndexes: Permission;
  listTableTriggers: Permission;
  executeQueryListing: QueryPermission;
  executeQueryInformation: QueryPermission;
  executeQueryModification: QueryPermission;
  executeQueryAnonBlock: QueryPermission;
  executeQueryUnknown: QueryPermission;
  listSavedQueries: Permission;
  getSavedQuery: Permission;
  createSavedQuery: Permission;
  updateSavedQuery: Permission;
  deleteSavedQuery: Permission;
  openTab: Permission;
  switchTab: Permission;
  listTabs: Permission;
  getTab: Permission;
  openTableTab: Permission;
  openTableStructureTab: Permission;
  openSavedQueryTab: Permission;
  updateTab: Permission;
  runQueryTab: Permission;
  closeTab: Permission;
  getQueryTabResult: Permission;
  getTableTabData: Permission;
}

/** What the notice for an "always-ask" permission shows. */
export interface ActionRequest {
  clientName: string;
  connectionName: string;
  /** Finishes "<client> wants to ...", e.g. "read entities". */
  action: string;
  /** The SQL about to run, when the request is for a query. */
  sql?: string;
}

/** The user's answer to an ActionRequest. */
export interface ActionAnswer {
  allowed: boolean;
  /** Set when the user edited the SQL and ran their version instead. */
  editedSql?: string;
}

/** What the approval dialog shows. */
export interface ApprovalRequester {
  token: string;
  clientName: string;
  connectionName: string;
  readOnlyMode: boolean;
}

export interface ConnectionsParams {}

export interface ConnectionsResult {
  connections: OpenConnection[];
}

export interface SchemasParams {
  token: string;
}

export interface SchemasResult {
  schemas: string[];
}

export interface TablesParams {
  token: string;
  schema?: string;
}

export interface TablesResult {
  tables: Entity[];
}

export interface ViewsParams {
  token: string;
  schema?: string;
}

export interface ViewsResult {
  views: Entity[];
}

export interface MaterializedViewsParams {
  token: string;
  schema?: string;
}

export interface MaterializedViewsResult {
  materializedViews: Entity[];
}

export interface RoutinesParams {
  token: string;
  schema?: string;
}

export interface RoutinesResult {
  routines: Routine[];
}

export interface TableParams {
  token: string;
  /** Table or view name. */
  name: string;
  schema?: string;
}

/** The table or view a table method was answered for. */
export interface TableResult {
  schema?: string;
  name: string;
  entityType: EntityType;
}

export interface ColumnsResult {
  columns: Column[];
}

/** Empty for views. */
export interface PrimaryKey {
  columnName: string;
  position: number;
}

export interface KeysResult {
  primaryKeys: PrimaryKey[];
  foreignKeys: ForeignKey[];
}

export interface IndexesResult {
  indexes: Index[];
}

export interface TriggersResult {
  triggers: Trigger[];
}

export interface OpenTabParams {
  token: string;
  tab: TabType;
  /** SQL to prefill a query tab with. */
  sql?: string;
}

export interface OpenTabResult {
  tabId: number;
}

export interface QueryParams {
  token: string;
  sql: string;
}

export interface QueryResult {
  results: StatementResult[];
  /** Set when the user edited the query, so these results are for this SQL. */
  editedSql?: string;
}

export interface SwitchTabParams {
  token: string;
  tabId: number;
}

/** The kind of an open tab, as the app names it, e.g. "query", "table", "table-properties". */
export type OpenTabType = string;

export interface TabSummary {
  id: number;
  type: OpenTabType;
  title: string;
  /** Whether it is the tab on screen. */
  active: boolean;
  /** Whether it has changes that are not saved. */
  unsaved: boolean;
  /** Table and table structure tabs. */
  name?: string;
  schema?: string;
  /** Query tabs opened from a saved query. */
  savedQueryId?: number;
}

export interface Tab extends TabSummary {
  /** The SQL in the editor of a query tab. */
  sql?: string;
  /** The filter of a table tab. */
  filters?: TableFilterInput;
}

export interface TabsParams {
  token: string;
}

export interface TabsResult {
  tabs: TabSummary[];
}

export interface TabParams {
  token: string;
  tabId: number;
}

export interface TabResult {
  tab: Tab;
}

export interface OpenTableTabParams {
  token: string;
  /** Table or view name. */
  name: string;
  schema?: string;
  /** Applied in the tab's filter builder. */
  filters?: TableFilterInput;
}

export interface OpenTableStructureTabParams {
  token: string;
  /** Table or view name. */
  name: string;
  schema?: string;
}

export interface OpenSavedQueryTabParams {
  token: string;
  /** Id of the saved query. */
  id: number;
}

export interface UpdateTabParams {
  token: string;
  tabId: number;
  /** New SQL for a query tab's editor. It is not run or saved. */
  sql: string;
}

export interface RunQueryTabParams {
  token: string;
  tabId: number;
}

/** What happened when a query tab was run. The rows stay in the app. */
export interface RunQueryTabResult {
  tabId: number;
  /**
   * - `succeeded`: every statement ran; the results are shown in the tab.
   * - `failed`: a statement failed; the error is shown in the tab.
   * - `needs-input`: the SQL has parameters, so the app asks the user for them.
   */
  status: "succeeded" | "failed" | "needs-input";
  /** How many result sets the tab shows. */
  resultCount?: number;
  /** Set when the run failed. */
  error?: string;
  /** Set when the user edited the SQL before allowing it, so this SQL ran instead. */
  editedSql?: string;
}

/** One block of cells the user selected in a result table. */
export interface QueryTabResultParams extends TabParams {
  /** Only the cells the user selected, instead of the whole shown result. */
  selected?: boolean;
}

export interface ResultRange {
  /** Titles of the columns, in order. */
  columns: string[];
  /** One array per row, with a value per column. */
  rows: unknown[][];
}

export interface QueryTabResult {
  tabId: number;
  /** Which result of the tab is shown, when it has several. Left out when the tab has no results. */
  resultIndex?: number;
  /** The whole shown result as one range, or each selected range. Empty when there is nothing to return. */
  ranges: ResultRange[];
}

export interface TableTabData {
  tabId: number;
  /** The rows shown as one range, or each selected range. */
  ranges: ResultRange[];
}

export interface CloseTabResult {
  /** False when the user kept the tab open, e.g. to keep unsaved changes. */
  closed: boolean;
}

export interface RequestAccessParams {
  clientName?: string;
  connection?: string;
}

/** The access presets offered when approving a client. Custom is any other combination. */
export type AccessPreset = "read-only" | "schema-only" | "full" | "custom";

/** The connection a client was approved on. The database path is left out. */
export type ApprovedConnection = Pick<
  OpenConnection,
  "id" | "name" | "connectionType" | "readOnlyMode"
>;

export interface RequestAccessResult {
  /** Pass it with --token to every later command. */
  token: string;
  connection: ApprovedConnection;
  /** The preset the access matches, or custom. */
  preset: AccessPreset;
  /** What the user allowed, by method. The query keys can also be always-ask. */
  access: Access;
}

export interface RevokeTokenParams {
  token: string;
}

export interface SavedQueriesParams {
  token: string;
}

export interface SavedQuerySummary {
  id: number;
  title: string;
  excerpt: string;
  folderId: number | null;
  updatedAt: string | null;
}

export interface SavedQuery extends SavedQuerySummary {
  text: string;
}

export interface SavedQueriesResult {
  savedQueries: SavedQuerySummary[];
}

export interface SavedQueryParams {
  token: string;
  id: number;
}

export interface SavedQueryResult {
  savedQuery: SavedQuery;
}

export interface CreateSavedQueryParams {
  token: string;
  title: string;
  text: string;
}

export interface DeleteSavedQueryResult {
  /** Id of the deleted saved query. */
  deleted: number;
}

export interface UpdateSavedQueryParams {
  token: string;
  id: number;
  title?: string;
  text?: string;
}

/** The app's CLI methods, by name: what each takes and returns. */
export interface Methods {
  listOpenConnections: (params: ConnectionsParams) => ConnectionsResult;
  listSchemas: (params: SchemasParams) => SchemasResult;
  listTables: (params: TablesParams) => TablesResult;
  listViews: (params: ViewsParams) => ViewsResult;
  listMaterializedViews: (
    params: MaterializedViewsParams,
  ) => MaterializedViewsResult;
  listRoutines: (params: RoutinesParams) => RoutinesResult;
  listTableColumns: (params: TableParams) => ColumnsResult;
  getTableKeys: (params: TableParams) => KeysResult;
  listTableIndexes: (params: TableParams) => IndexesResult;
  listTableTriggers: (params: TableParams) => TriggersResult;
  executeQuery: (params: QueryParams) => QueryResult;
  openTab: (params: OpenTabParams) => OpenTabResult;
  switchTab: (params: SwitchTabParams) => void;
  listTabs: (params: TabsParams) => TabsResult;
  getTab: (params: TabParams) => TabResult;
  openTableTab: (params: OpenTableTabParams) => OpenTabResult;
  openTableStructureTab: (params: OpenTableStructureTabParams) => OpenTabResult;
  openSavedQueryTab: (params: OpenSavedQueryTabParams) => OpenTabResult;
  updateTab: (params: UpdateTabParams) => void;
  runQueryTab: (params: RunQueryTabParams) => RunQueryTabResult;
  closeTab: (params: TabParams) => CloseTabResult;
  getQueryTabResult: (params: QueryTabResultParams) => QueryTabResult;
  getTableTabData: (params: QueryTabResultParams) => TableTabData;
  listSavedQueries: (params: SavedQueriesParams) => SavedQueriesResult;
  getSavedQuery: (params: SavedQueryParams) => SavedQueryResult;
  createSavedQuery: (params: CreateSavedQueryParams) => SavedQueryResult;
  updateSavedQuery: (params: UpdateSavedQueryParams) => void;
  deleteSavedQuery: (params: SavedQueryParams) => DeleteSavedQueryResult;
  requestAccess: (params: RequestAccessParams) => RequestAccessResult;
  revokeToken: (params: RevokeTokenParams) => void;
}

/** One open connection as reported by the `connections` command. */
export interface OpenConnection {
  /** Stable for the lifetime of the renderer that owns the connection. */
  id: string;
  name: string;
  connectionType: string;
  defaultDatabase?: string;
  readOnlyMode: boolean;
}

export interface Entity {
  schema?: string;
  name: string;
  entityType: EntityType;
}

export interface Routine extends Entity {
  /** function, procedure, ... */
  routineType?: string;
  returnType?: string;
}

export interface Column {
  name: string;
  dataType: string;
  nullable?: boolean;
  defaultValue?: string | null;
  comment?: string;
  ordinalPosition?: number;
  generated?: boolean;
  array?: boolean;
  enumValues?: string[];
}

/** A binary cell value, which JSON has no type for. */
export interface BinaryValue {
  type: "binary";
  encoding: "hex";
  data: string;
}

export interface StatementResult {
  command: string | null;
  columns: string[];
  /** One array per row, in the order of `columns`. */
  rows: unknown[][];
  rowCount: number;
  totalRowCount: number;
  truncated: boolean;
  /** The row cap that applied, so a truncated result is self-explanatory. */
  maxRows: number;
  affectedRows: number | null;
}

export interface IndexColumn {
  name: string;
  order?: string | number;
  prefix?: number | null;
}

export interface Index {
  id: string;
  table: string;
  schema: string;
  name: string;
  columns: IndexColumn[];
  unique: boolean;
  primary: boolean;
  nullsNotDistinct?: boolean;
}

export interface ForeignKey {
  constraintName?: string;
  fromSchema: string;
  fromTable: string;
  fromColumn: string | string[];
  toSchema: string;
  toTable: string;
  toColumn: string | string[];
  onUpdate?: string;
  onDelete?: string;
  isComposite: boolean;
}

export interface Trigger {
  name: string;
  timing: string;
  manipulation: string;
  action: string;
  condition: string | null;
  table: string;
  schema?: string;
}

export type ErrorCode =
  | "NOT_RUNNING"
  | "CLI_DISABLED"
  | "NO_OPEN_CONNECTIONS"
  | "NOT_APPROVED"
  | "INVALID_TOKEN"
  | "APPROVAL_DENIED"
  | "APPROVAL_PENDING"
  | "CONNECTION_CLOSED"
  | "APP_CLOSED"
  | "ACTION_DENIED"
  | "NOT_PERMITTED"
  | "UNKNOWN_CONNECTION"
  | "AMBIGUOUS_CONNECTION"
  | "INVALID_PARAMS"
  | "NOT_FOUND"
  | "AMBIGUOUS_ENTITY"
  | "READ_ONLY"
  | "QUERY_FAILED"
  | "INTERNAL";

export const CLI_ERROR_CODE = -32000;

/** What a CliError's `data` holds. */
export interface CliErrorData {
  code: ErrorCode;
  /** What to do about it. Written for whoever (or whatever) reads the terminal. */
  hint?: string;
  /** Shown to MCP clients instead of `hint`, for hints that name `bks` commands or flags. */
  mcpHint?: string;
  details?: unknown;
}

export class CliError extends JSONRPCErrorException {
  declare data: CliErrorData;

  constructor(
    code: ErrorCode,
    message: string,
    options: { hint?: string; mcpHint?: string; details?: unknown } = {},
  ) {
    super(message, CLI_ERROR_CODE, {
      code,
      hint: options.hint,
      mcpHint: options.mcpHint,
      details: options.details,
    });
    // json-rpc-2.0 resets the prototype, which breaks instanceof CliError
    Object.setPrototypeOf(this, CliError.prototype);
    this.name = "CliError";
  }
}

/** Whether `error` is a CliError, thrown here or received from the app. */
export function isCliError(error: unknown): error is CliError {
  return (
    error instanceof JSONRPCErrorException && error.code === CLI_ERROR_CODE
  );
}
