import type { ExecutionType } from "sql-query-identifier";

/** Hard cap on the number of rows a single `runQuery` result returns. */
export const MAX_QUERY_ROWS = 20000;

export const METHODS = [
  "getConnections",
  "getSchemas",
  "getEntities",
  "getTableStructure",
  "runQuery",
  "openTab",
  "switchTab",
  "getSavedQueries",
  "getSavedQuery",
  "createSavedQuery",
  "updateSavedQuery",
  "requestAccess",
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
  | "listingQueriesRun"
  | "informationQueriesRun"
  | "modificationQueriesRun"
  | "anonBlockQueriesRun"
  | "unknownQueriesRun";

export const QUERY_ACCESS_EXECUTION_TYPES: Record<
  QueryAccessKey,
  ExecutionType
> = {
  listingQueriesRun: "LISTING",
  informationQueriesRun: "INFORMATION",
  modificationQueriesRun: "MODIFICATION",
  anonBlockQueriesRun: "ANON_BLOCK",
  unknownQueriesRun: "UNKNOWN",
};

/** What the user approved a client to do on one connection. */
export interface Access {
  entitiesRead: Permission;
  columnsRead: Permission;
  relationsRead: Permission;
  listingQueriesRun: Permission;
  informationQueriesRun: Permission;
  modificationQueriesRun: Permission;
  anonBlockQueriesRun: Permission;
  unknownQueriesRun: Permission;
  savedQueriesRead: Permission;
  savedQueriesWrite: Permission;
  openTabs: Permission;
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
  clientId: string;
  clientName: string;
  connectionName: string;
  readOnlyMode: boolean;
}

export interface ConnectionsParams { }

export interface ConnectionsResult {
  connections: OpenConnection[];
}

export interface SchemasParams {
  /** Name or id of the open connection to use. Optional when only one connection is open or approved. */
  connection?: string;
}

export interface SchemasResult {
  schemas: string[];
}

export interface EntitiesParams {
  connection?: string;
  schema?: string;
  /** Defaults to every type. */
  entityTypes?: EntityType[];
}

export interface EntitiesResult {
  schema?: string;
  entities: Entity[];
  warnings: string[];
}

export interface StructureParams {
  connection?: string;
  /** Table or view name. */
  name: string;
  schema?: string;
}

export interface StructureResult {
  schema?: string;
  name: string;
  entityType: EntityType;
  description: string | null;
  columns: Column[];
  primaryKeys: string[];
  indexes: Index[];
  relations: ForeignKey[];
  triggers: Trigger[];
  partitions: Partition[];
  size: number | null;
  indexSize: number | null;
  owner: string | null;
  createdAt: string | null;
  createScript: string | null;
  warnings: string[];
}

export interface OpenTabParams {
  connection?: string;
  tab: TabType;
  /** SQL to prefill a query tab with. */
  sql?: string;
}

export interface OpenTabResult {
  tabId: number;
}

export interface QueryParams {
  connection?: string;
  sql: string;
}

export interface QueryResult {
  results: StatementResult[];
  /** Set when the user edited the query, so these results are for this SQL. */
  editedSql?: string;
}

export interface SwitchTabParams {
  connection?: string;
  tabId: number;
}

export interface RequestAccessParams {
  clientName?: string;
  connection?: string;
}

export interface RequestAccessResult {
  access: Access;
}

export interface SavedQueriesParams {
  connection?: string;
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
  connection?: string;
  id: number;
}

export interface SavedQueryResult {
  savedQuery: SavedQuery;
}

export interface CreateSavedQueryParams {
  connection?: string;
  title: string;
  text: string;
}

export interface UpdateSavedQueryParams {
  connection?: string;
  id: number;
  title?: string;
  text?: string;
}

/** The app's CLI methods, by name: what each takes and returns. */
export interface Methods {
  getConnections: (params: ConnectionsParams) => ConnectionsResult;
  getSchemas: (params: SchemasParams) => SchemasResult;
  getEntities: (params: EntitiesParams) => EntitiesResult;
  getTableStructure: (params: StructureParams) => StructureResult;
  runQuery: (params: QueryParams) => QueryResult;
  openTab: (params: OpenTabParams) => OpenTabResult;
  switchTab: (params: SwitchTabParams) => void;
  getSavedQueries: (params: SavedQueriesParams) => SavedQueriesResult;
  getSavedQuery: (params: SavedQueryParams) => SavedQueryResult;
  createSavedQuery: (params: CreateSavedQueryParams) => SavedQueryResult;
  updateSavedQuery: (params: UpdateSavedQueryParams) => void;
  requestAccess: (params: RequestAccessParams) => RequestAccessResult;
}

export interface Request {
  /** Missing from clients older than ids on the wire. */
  id?: string;
  name: string;
  args: unknown;
}

export interface RequestOptions {
  /** Id for this request, so it can be cancelled with cancel(). Generated when left out. */
  id?: string;
  signal?: AbortSignal;
}

export type Method = (...args: unknown[]) => unknown;

/** What RpcServer passes to a handler after its args. */
export interface CallContext {
  /** Aborted when the request is cancelled. */
  signal?: AbortSignal;
  /** The request being handled. Missing for notifications. */
  request?: Request;
  /** Who sent it? */
  clientId: string;
}

export interface NodeMessagePort {
  postMessage(message: unknown): void;
  on(event: "message", listener: (event: { data: any }) => void): unknown;
  off(event: "message", listener: (event: { data: any }) => void): unknown;
}

export type Port = MessagePort | NodeMessagePort;

/** A one-way message to a named handler. Nothing is sent back. */
export interface Notification {
  name: string;
  args: unknown;
}

/** What travels over the socket or port: one of these per line or post. */
export type Message =
  | { type: "request"; input: Request; clientId: string }
  | { type: "notification"; input: Notification; clientId: string }
  | { type: "response"; input: Reply };

export type ErrorCode =
  | "USAGE"
  | "NOT_RUNNING"
  | "CLI_DISABLED"
  | "NO_OPEN_CONNECTIONS"
  | "NOT_APPROVED"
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

export type Reply = {
  /** Null when the request could not be parsed. */
  id: string | null;
  type: "reply" | "error";
  data?: unknown;
  error?: string;
  errorName?: string;
  errorCode?: ErrorCode;
  errorHint?: string;
  errorDetail?: unknown;
  stack?: string;
};

/** Thrown when a request was cancelled before it finished. */
export class CancelError extends Error {
  constructor(
    readonly requestId: string,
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
  /** Whether the calling client has been approved for this connection. */
  approved: boolean;
}

export interface Entity {
  schema?: string;
  name: string;
  entityType: EntityType;
  /** Routines only: function, procedure, ... */
  routineType?: string;
  returnType?: string;
}

export interface Column {
  name: string;
  dataType: string;
  nullable?: boolean;
  defaultValue?: string | null;
  primaryKey?: boolean;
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

export interface Partition {
  name: string;
  schema: string;
  expression: string;
  num: number;
}
