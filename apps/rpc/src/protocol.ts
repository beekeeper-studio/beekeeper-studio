import {
  JSONRPC,
  type JSONRPCErrorResponse,
  type JSONRPCID,
  type JSONRPCRequest,
  type JSONRPCResponse,
} from "json-rpc-2.0";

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
  request: JSONRPCRequest;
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
export function isMessage(message: unknown): message is JSONRPCRequest {
  return (
    (message as JSONRPCRequest)?.jsonrpc === JSONRPC &&
    typeof (message as JSONRPCRequest).method === "string"
  );
}

/** Whether `message` is a request, which needs a response, rather than a notification. */
export function isRequest(message: JSONRPCRequest): boolean {
  return "id" in message;
}

/** Whether `message` is a response: it carries `result` or `error`. */
export function isResponse(message: unknown): message is JSONRPCResponse {
  return (
    (message as JSONRPCResponse)?.jsonrpc === JSONRPC &&
    "id" in (message as JSONRPCResponse) &&
    ("result" in (message as JSONRPCResponse) || "error" in (message as JSONRPCResponse))
  );
}

export interface CancelParams {
  id: JSONRPCID;
}

export interface BuiltinMethodMap {
  "$/cancelRequest": (params: CancelParams) => void;
}

export interface CancelNotification extends JSONRPCRequest {
  method: "$/cancelRequest";
  params: CancelParams;
}

export const RpcErrorCode = {
  /** The method failed with a CliError. */
  CliError: -32000,
  /** The client could not reach the server or read its response. */
  TransportError: -32001,
  /** The request was cancelled before it finished. */
  RequestCancelled: -32800,
} as const;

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

export function isErrorResponse(
  response: JSONRPCResponse,
): response is JSONRPCErrorResponse {
  return "error" in response;
}

/** Thrown when a request was cancelled before it finished. */
export class CancelError extends Error {
  constructor(
    readonly requestId: JSONRPCID,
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
