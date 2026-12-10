import {
  CancelError,
  CliError,
  JSONRPC_VERSION,
  RpcError,
  RpcErrorCode,
  isErrorResponse,
  isResponse,
} from "./protocol";
import type {
  BuiltinNotificationMap,
  ErrorObject,
  Method,
  Notification,
  Port,
  Request,
  RequestId,
  RequestOptions,
  Response,
} from "./protocol";

/** The error a request rejects with for a JSON-RPC error object. */
export function fromErrorObject(id: RequestId, error: ErrorObject): Error {
  if (error.code === RpcErrorCode.RequestCancelled) {
    return new CancelError(id, error.message);
  }
  if (error.code === RpcErrorCode.CliError && error.data?.code) {
    return new CliError(error.data.code as CliError["code"], error.message, {
      hint: error.data.hint,
      details: error.data.details,
    });
  }
  return new RpcError(error.code, error.message, error.data);
}

/**
 * Calls the methods a RpcServer registered, over any port that reaches
 * that renderer. Responses come back over the same port.
 */
export class RpcClient<
  MethodMap extends Record<keyof MethodMap, Method> = Record<string, Method>,
  NotificationMap extends Record<keyof NotificationMap, Method> = Record<
    string,
    Method
  >,
> {
  private listenerCount = 0;

  constructor(private readonly port: Port) { }

  request<K extends keyof MethodMap & string>(
    method: K,
    params?: Parameters<MethodMap[K]>[0],
    options: RequestOptions = {},
  ): Promise<Awaited<ReturnType<MethodMap[K]>>> {
    const id = options.id ?? crypto.randomUUID();
    const { resolve, reject, promise } = Promise.withResolvers<any>();
    const onAbort = () => this.notify("$/cancelRequest", { id });
    const onMessage = (event: { data: Response }) => {
      const response = event.data;

      if (!isResponse(response) || response.id !== id) {
        return;
      }

      // Cleanup first, then respond
      if ("removeEventListener" in this.port) {
        this.port.removeEventListener("message", onMessage);
      } else {
        this.port.off("message", onMessage);
      }
      this.listenerCount--;
      options.signal?.removeEventListener("abort", onAbort);

      if (isErrorResponse(response)) {
        reject(fromErrorObject(id, response.error));
      } else {
        resolve(response.result);
      }
    };

    if ("addEventListener" in this.port) {
      this.port.addEventListener("message", onMessage);
    } else {
      this.port.on("message", onMessage);
    }

    this.listenerCount++;
    options.signal?.addEventListener("abort", onAbort, { once: true });

    const request: Request = { jsonrpc: JSONRPC_VERSION, id, method };
    if (params !== undefined) {
      request.params = params;
    }
    this.port.postMessage(request);

    return promise;
  }

  notify<K extends keyof (NotificationMap & BuiltinNotificationMap) & string>(
    method: K,
    params: Parameters<(NotificationMap & BuiltinNotificationMap)[K]>[0],
  ): void {
    const notification: Notification = { jsonrpc: JSONRPC_VERSION, method };
    if (params !== undefined) {
      notification.params = params;
    }
    this.port.postMessage(notification);
  }

  getListenerCount() {
    return this.listenerCount;
  }
}
