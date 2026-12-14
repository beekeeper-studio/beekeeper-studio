import {
  JSONRPCClient,
  JSONRPCErrorException,
  createJSONRPCRequest,
  type JSONRPCResponse,
} from "json-rpc-2.0";
import {
  expandMethod,
  isConnectError,
  isErrorResponse,
  isResponse,
} from "./protocol";
import type {
  BuiltinMethodMap,
  Method,
  Port,
  RequestOptions,
} from "./protocol";

export interface RpcClientOptions {
  /** Called when the socket can't be reached, before the request rejects. */
  onConnectError?: (error: unknown) => void;
}

/**
 * Calls the methods a RpcServer registered, over any port that reaches
 * that renderer. Responses come back over the same port.
 */
export class RpcClient<
  MethodMap extends Record<keyof MethodMap, Method> = Record<string, Method>,
> {
  private listenerCount = 0;
  private readonly client: JSONRPCClient;

  constructor(
    private readonly port: Port,
    private readonly options: RpcClientOptions = {},
  ) {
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

    const name = expandMethod(method, params);
    const request = createJSONRPCRequest(id, name, params);
    const response = await this.client.requestAdvanced(request);
    if (isErrorResponse(response)) {
      const error = new JSONRPCErrorException(
        response.error.message,
        response.error.code,
        response.error.data,
      );
      if (isConnectError(error)) {
        this.options.onConnectError?.(error);
      }
      throw error;
    }
    return response.result;
  }

  notify<K extends keyof (MethodMap & BuiltinMethodMap) & string>(
    method: K,
    params: Parameters<(MethodMap & BuiltinMethodMap)[K]>[0],
  ): void {
    const name = expandMethod(method, params);
    this.client.notify(name, params);
  }

  getListenerCount() {
    return this.listenerCount;
  }
}
