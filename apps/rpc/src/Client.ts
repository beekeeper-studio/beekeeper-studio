import { JSONRPCErrorCode, JSONRPCErrorException } from "json-rpc-2.0";
import { CliError, RpcErrorCode } from "./protocol";
import type { Methods, RequestOptions } from "./protocol";
import { RpcClient } from "./RpcClient";
import { SocketClientPort } from "./SocketClientPort";
import { defaultCliSocketPath } from "./socketPath";

export const CLI_EXIT_OK = 0;
export const CLI_EXIT_ERROR = 1;
export const CLI_EXIT_USAGE = 2;

const CONNECT_ERROR_CODE =
  /^(ENOENT|ECONNREFUSED|EACCES|ENOTSOCK|EPIPE|ECONNRESET)$/;

/** JSON-RPC errors that mean the request itself was wrong, which the CLI reports as usage errors. */
const USAGE_RPC_CODES: readonly number[] = [
  JSONRPCErrorCode.ParseError,
  JSONRPCErrorCode.InvalidRequest,
  JSONRPCErrorCode.MethodNotFound,
  JSONRPCErrorCode.InvalidParams,
];

/** Whether `error` is a failure to reach the app's socket at all. */
export function isConnectError(error: unknown): boolean {
  return (
    error instanceof JSONRPCErrorException &&
    error.code === RpcErrorCode.TransportError &&
    CONNECT_ERROR_CODE.test(error.data?.code ?? "")
  );
}

/** A CliError for any other JSON-RPC error, so the CLI has one kind of error to report. */
function toCliError(error: JSONRPCErrorException): CliError {
  if (USAGE_RPC_CODES.includes(error.code)) {
    return new CliError("USAGE", error.message);
  }
  return new CliError("INTERNAL", error.message);
}

export interface ClientOptions {
  /** Defaults to the installed app's socket. */
  socketPath?: string;
  /** Called when the socket can't be reached, before the request rejects. */
  onConnectError?: (error: unknown) => void;
}

export class Client extends RpcClient<Methods> {
  /** The socket this client talks to. */
  readonly socketPath: string;

  constructor(public readonly options: ClientOptions = {}) {
    const socketPath = options.socketPath ?? defaultCliSocketPath();
    super(new SocketClientPort(socketPath));
    this.socketPath = socketPath;
  }

  /**
   * Tells the app to stop the request. Only a notification: the request
   * rejects with CancelError once the app replies.
   */
  cancel(id: string): void {
    this.notify("$/cancelRequest", { id });
  }

  override async request<K extends keyof Methods & string>(
    method: K,
    params?: Parameters<Methods[K]>[0],
    options: RequestOptions = {},
  ): Promise<Awaited<ReturnType<Methods[K]>>> {
    try {
      return await super.request(method, params, options);
    } catch (error) {
      if (!(error instanceof JSONRPCErrorException)) {
        throw error;
      }
      if (isConnectError(error)) {
        this.options.onConnectError?.(error);
        // Keep the socket's code (ENOENT, ...) for callers without onConnectError.
        throw error;
      }
      throw toCliError(error);
    }
  }
}
