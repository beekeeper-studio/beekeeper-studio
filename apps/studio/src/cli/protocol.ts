import { JSONRPCErrorException } from "json-rpc-2.0";
import type { ExecutionType } from "sql-query-identifier";
import type {
  DatabaseEntity,
  ExtendedTableColumn,
  PrimaryKeyColumn,
  Routine,
  TableFilter,
  TableIndex,
  TableTrigger,
} from "@/lib/db/models";
import type { TabType } from "@/common/transport/TransportOpenTab";
import type { TableKey } from "@shared/lib/dialects/models";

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

export type OpenableTabType = (typeof TAB_TYPES)[number];

/** Builder rows, or a raw condition such as `name like 'A%'`. */
export type TableFilterInput = string | TableFilter[];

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
  closeTab: Permission;
  getQueryTabResult: Permission;
  getTableTabData: Permission;
}

/** What the notice for an "always-ask" permission shows. */
export interface ActionRequest {
  clientName: string;
  connectionName: string;
  /** Finishes "<client> wants to ...", e.g. "run LISTING statements". */
  action: string;
  /** The SQL about to run. */
  sql: string;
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
  tables: DatabaseEntity[];
}

export interface ViewsParams {
  token: string;
  schema?: string;
}

export interface ViewsResult {
  views: DatabaseEntity[];
}

export interface MaterializedViewsParams {
  token: string;
  schema?: string;
}

export interface MaterializedViewsResult {
  materializedViews: DatabaseEntity[];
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

export interface ColumnsResult {
  columns: ExtendedTableColumn[];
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
  tab: OpenableTabType;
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

export interface Tab {
  id: number;
  type: TabType;
  title: string;
  /** Whether it is the tab on screen. */
  active: boolean;
  /** Whether it has changes that are not saved. */
  unsaved: boolean;
  /** Table and table structure tabs. */
  name?: string;
  schema?: string;
  /** The filter of a table tab. Left out by listTabs. */
  filters?: TableFilterInput;
}

export interface QueryTab extends Tab {
  type: "query";
  savedQueryId?: number;
  sql?: string;
}

export interface TabsParams {
  token: string;
}

export interface TabsResult {
  tabs: (Tab | QueryTab)[];
}

export interface TabParams {
  token: string;
  tabId: number;
}

export interface TabResult {
  tab: Tab | QueryTab;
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
