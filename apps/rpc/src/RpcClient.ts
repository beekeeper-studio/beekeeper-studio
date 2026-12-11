import {
  JSONRPCClient,
  JSONRPCErrorException,
  createJSONRPCRequest,
  type JSONRPCError,
  type JSONRPCID,
  type JSONRPCResponse,
} from "json-rpc-2.0";
import {
  CancelError,
  CliError,
  RpcErrorCode,
  isErrorResponse,
  isResponse,
} from "./protocol";
import type {
  BuiltinNotificationMap,
  Method,
  Port,
  RequestOptions,
} from "./protocol";

/** The error a request rejects with for a JSON-RPC error object. */
export function fromErrorObject(id: JSONRPCID, error: JSONRPCError): Error {
  if (error.code === RpcErrorCode.RequestCancelled) {
    return new CancelError(id, error.message);
  }
  if (error.code === RpcErrorCode.CliError && error.data?.code) {
    return new CliError(error.data.code as CliError["code"], error.message, {
      hint: error.data.hint,
      mcpHint: error.data.mcpHint,
      details: error.data.details,
    });
  }
  return new JSONRPCErrorException(error.message, error.code, error.data);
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
  private readonly client: JSONRPCClient;

  constructor(private readonly port: Port) {
    this.client = new JSONRPCClient((payload) =>
      this.port.postMessage(payload),
    );
  }

  async request<K extends keyof MethodMap & string>(
    method: K,
    params?: Parameters<MethodMap[K]>[0],
    options: RequestOptions = {},
  ): Promise<Awaited<ReturnType<MethodMap[K]>>> {
    const id = options.id ?? crypto.randomUUID();
    const onAbort = () => this.notify("$/cancelRequest", { id });
    const onMessage = (event: { data: JSONRPCResponse }) => {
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
      this.client.receive(response);
    };

    if ("addEventListener" in this.port) {
      this.port.addEventListener("message", onMessage);
    } else {
      this.port.on("message", onMessage);
    }

    this.listenerCount++;
    options.signal?.addEventListener("abort", onAbort, { once: true });

    const request = createJSONRPCRequest(id, method, params);
    const response = await this.client.requestAdvanced(request);
    if (isErrorResponse(response)) {
      throw fromErrorObject(id, response.error);
    }
    return response.result;
  }

  notify<K extends keyof (NotificationMap & BuiltinNotificationMap) & string>(
    method: K,
    params: Parameters<(NotificationMap & BuiltinNotificationMap)[K]>[0],
  ): void {
    this.client.notify(method, params);
  }

  getListenerCount() {
    return this.listenerCount;
  }
}
