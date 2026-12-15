import {
  JSONRPC,
  JSONRPCErrorCode,
  JSONRPCErrorException,
  type JSONRPCErrorResponse,
  type JSONRPCID,
  type JSONRPCRequest,
  type JSONRPCResponse,
} from "json-rpc-2.0";
import type { McpCaller } from "./mcp";
import type { Logger } from "./SocketServerPort";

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
  /** Set for calls from an MCP client. Comes from its socket, never from the params. */
  mcp?: McpCaller;
  log: Logger;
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
  /** The client could not reach the server or read its response. */
  TransportError: -32001,
  /** The request was cancelled before it finished. */
  RequestCancelled: -32800,
} as const;

/** What a JSON-RPC error object's `data` holds. */
export interface ErrorData {
  /** The name of the error the method threw, such as "TypeError". */
  name?: string;
  /** The `code` of the error the method threw, such as "ENOENT". */
  code?: string;
  hint?: string;
  details?: unknown;
}

export function isErrorResponse(
  response: JSONRPCResponse,
): response is JSONRPCErrorResponse {
  return "error" in response;
}

export function isCancelError(error: unknown): error is JSONRPCErrorException {
  return (
    error instanceof JSONRPCErrorException &&
    error.code === RpcErrorCode.RequestCancelled
  );
}

const CONNECT_ERROR_CODE =
  /^(ENOENT|ECONNREFUSED|EACCES|ENOTSOCK|EPIPE|ECONNRESET)$/;

/** Whether `error` is a failure to reach the app's socket at all. */
export function isConnectError(error: unknown): boolean {
  return (
    error instanceof JSONRPCErrorException &&
    error.code === RpcErrorCode.TransportError &&
    CONNECT_ERROR_CODE.test(error.data?.code ?? "")
  );
}

/** JSON-RPC errors that mean the request itself was wrong, which the CLI reports as usage errors. */
const USAGE_RPC_CODES: readonly number[] = [
  JSONRPCErrorCode.ParseError,
  JSONRPCErrorCode.InvalidRequest,
  JSONRPCErrorCode.MethodNotFound,
  JSONRPCErrorCode.InvalidParams,
];

/** Whether `error` means the request itself was wrong, such as invalid params. */
export function isUsageError(error: unknown): boolean {
  return (
    error instanceof JSONRPCErrorException &&
    USAGE_RPC_CODES.includes(error.code)
  );
}

/** Fills each `{name}` in a method such as `tab/{tabId}/run` from `values`. */
export function expandMethod(method: string, values: unknown): string {
  const record = values as Record<string, unknown> | undefined;
  return method.replace(/\{(\w+)\}/g, (_match, name) =>
    String(record?.[name]),
  );
}
