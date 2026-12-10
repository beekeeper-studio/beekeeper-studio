import type { ExecutionType } from "sql-query-identifier";

/** Hard cap on the number of rows a single `executeQuery` result returns. */
export const MAX_QUERY_ROWS = 20000;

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
  "listSavedQueries",
  "getSavedQuery",
  "createSavedQuery",
  "updateSavedQuery",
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

export type Permission = "allow" | "always-ask" | "deny";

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
  executeQueryListing: Permission;
  executeQueryInformation: Permission;
  executeQueryModification: Permission;
  executeQueryAnonBlock: Permission;
  executeQueryUnknown: Permission;
  listSavedQueries: Permission;
  getSavedQuery: Permission;
  createSavedQuery: Permission;
  updateSavedQuery: Permission;
  openTab: Permission;
  switchTab: Permission;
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

export interface ColumnsResult extends TableResult {
  columns: Column[];
}

/** Empty for views. */
export interface KeysResult extends TableResult {
  primaryKeys: string[];
  foreignKeys: ForeignKey[];
}

/** Empty for views. */
export interface IndexesResult extends TableResult {
  indexes: Index[];
}

/** Empty for views. */
export interface TriggersResult extends TableResult {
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

export interface RequestAccessParams {
  clientName?: string;
  connection?: string;
}

export interface RequestAccessResult {
  token: string;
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
  listSavedQueries: (params: SavedQueriesParams) => SavedQueriesResult;
  getSavedQuery: (params: SavedQueryParams) => SavedQueryResult;
  createSavedQuery: (params: CreateSavedQueryParams) => SavedQueryResult;
  updateSavedQuery: (params: UpdateSavedQueryParams) => void;
  requestAccess: (params: RequestAccessParams) => RequestAccessResult;
  revokeToken: (params: RevokeTokenParams) => void;
}

/** The only JSON-RPC version spoken. Every message carries it as `jsonrpc`. */
export const JSONRPC_VERSION = "2.0";

/**
 * A request id. RpcClient sends strings; a server answers numbers and null as
 * well, as JSON-RPC allows.
 */
export type RequestId = string | number | null;

/** A JSON-RPC 2.0 request: a call that gets exactly one response. */
export interface Request<P = unknown> {
  jsonrpc: typeof JSONRPC_VERSION;
  id: RequestId;
  method: string;
  /** By-name params. Left out when the method takes none. */
  params?: P;
}

/** A JSON-RPC 2.0 notification: a request without an id, which gets no response. */
export interface Notification<P = unknown> {
  jsonrpc: typeof JSONRPC_VERSION;
  method: string;
  params?: P;
}

export interface RequestOptions {
  /** Id for this request, so it can be cancelled with cancel(). Generated when left out. */
  id?: string;
  signal?: AbortSignal;
}

export type Method = (...args: unknown[]) => unknown;

export interface Disposable {
  dispose(): void;
}

export interface RequestContext {
  signal: AbortSignal;
  request: Request;
  /** When the server received the request, in ms since the epoch. */
  startedAt: number;
}

export interface NodeMessagePort {
  postMessage(message: unknown): void;
  on(event: "message", listener: (event: { data: any }) => void): unknown;
  off(event: "message", listener: (event: { data: any }) => void): unknown;
}

export type Port = MessagePort | NodeMessagePort;

/** Whether `message` is a request or a notification, as opposed to a response or anything else. */
export function isMessage(message: unknown): message is Request | Notification {
  return (
    (message as Request)?.jsonrpc === JSONRPC_VERSION &&
    typeof (message as Request).method === "string"
  );
}

/** Whether `message` is a request, which needs a response, rather than a notification. */
export function isRequest(message: Request | Notification): message is Request {
  return "id" in message;
}

/** Whether `message` is a response: it carries `result` or `error`. */
export function isResponse(message: unknown): message is Response {
  return (
    (message as Response)?.jsonrpc === JSONRPC_VERSION &&
    "id" in (message as Response) &&
    ("result" in (message as Response) || "error" in (message as Response))
  );
}

export interface CancelParams {
  id: RequestId;
}

export interface BuiltinNotificationMap {
  "$/cancelRequest": (params: CancelParams) => void;
}

export interface CancelNotification extends Notification<CancelParams> {
  method: "$/cancelRequest";
  params: CancelParams;
}

/**
 * The `code` of a JSON-RPC error object. -32700 to -32603 are the
 * specification's; the rest are in the range it leaves to implementations.
 */
export const RpcErrorCode = {
  /** The text was not valid JSON. */
  ParseError: -32700,
  /** The JSON was not a valid request object. */
  InvalidRequest: -32600,
  MethodNotFound: -32601,
  InvalidParams: -32602,
  InternalError: -32603,
  /** The method failed with a CliError. `data.code` says which. */
  CliError: -32000,
  /** The client could not reach the server or read its response. Never sent over the wire. */
  TransportError: -32001,
  /** The request was cancelled before it finished. */
  RequestCancelled: -32800,
} as const;

export type ErrorCode =
  | "USAGE"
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
  | "NOT_FOUND"
  | "AMBIGUOUS_ENTITY"
  | "READ_ONLY"
  | "QUERY_FAILED"
  | "INTERNAL";

export interface ErrorPayload {
  code: ErrorCode;
  message: string;
  /** What to do about it. Written for whoever (or whatever) reads the terminal. */
  hint?: string;
  details?: unknown;
}

/** What a JSON-RPC error object's `data` holds. */
export interface ErrorData {
  /** The name of the error the method threw, such as "CliError". */
  name?: string;
  /** A CliError's code, or the `code` of another error, such as "ENOENT". */
  code?: string;
  hint?: string;
  details?: unknown;
}

/** A JSON-RPC 2.0 error object. */
export interface ErrorObject {
  code: number;
  message: string;
  data?: ErrorData;
}

export interface SuccessResponse<R = unknown> {
  jsonrpc: typeof JSONRPC_VERSION;
  id: RequestId;
  result: R;
}

export interface ErrorResponse {
  jsonrpc: typeof JSONRPC_VERSION;
  /** Null when the request's id could not be read. */
  id: RequestId;
  error: ErrorObject;
}

/** A JSON-RPC 2.0 response: exactly one of `result` and `error`. */
export type Response<R = unknown> = SuccessResponse<R> | ErrorResponse;

export function isErrorResponse(response: Response): response is ErrorResponse {
  return "error" in response;
}

/** A response object that is a success. JSON-RPC requires `result`, so undefined becomes null. */
export function successResponse(id: RequestId, result: unknown): SuccessResponse {
  return { jsonrpc: JSONRPC_VERSION, id, result: result === undefined ? null : result };
}

/** Rejected by RpcClient when the response is an error that is not a CliError or CancelError. */
export class RpcError extends Error {
  constructor(
    /** The JSON-RPC error code, see RpcErrorCode. */
    readonly code: number,
    message: string,
    readonly data?: ErrorData,
  ) {
    super(message);
    this.name = "RpcError";
  }
}

/** Thrown when a request was cancelled before it finished. */
export class CancelError extends Error {
  constructor(
    readonly requestId: RequestId,
    message = "The request was cancelled.",
  ) {
    super(message);
    this.name = "CancelError";
  }
}

export class CliError extends Error {
  code: ErrorCode;
  hint?: string;
  details?: unknown;

  constructor(
    code: ErrorCode,
    message: string,
    options: { hint?: string; details?: unknown } = {},
  ) {
    super(message);
    this.name = "CliError";
    this.code = code;
    this.hint = options.hint;
    this.details = options.details;
  }

  toPayload(): ErrorPayload {
    const payload: ErrorPayload = { code: this.code, message: this.message };
    if (this.hint) payload.hint = this.hint;
    if (this.details !== undefined) payload.details = this.details;
    return payload;
  }
}

/** Whether `value` is a CliError. */
export function isCliError(value: unknown): value is CliError {
  return value instanceof CliError || (value as any)?.name === "CliError";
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
  rows: Record<string, unknown>[];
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
