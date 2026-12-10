import {
  JSONRPC,
  JSONRPCErrorCode,
  JSONRPCServer,
  type JSONRPCError,
  type JSONRPCErrorResponse,
  type JSONRPCID,
  type JSONRPCRequest,
  type JSONRPCResponse,
} from "json-rpc-2.0";
import {
  CancelError,
  RpcErrorCode,
  isCliError,
  isMessage,
  isRequest,
  successResponse,
} from "./protocol";
import type {
  Disposable,
  CancelNotification,
  ErrorData,
  RequestContext,
  Method,
  Port,
} from "./protocol";

/** Thrown by RpcServer.invoke when nothing is registered under the name. */
export class UnknownMethodError extends Error {
  constructor(
    readonly method: string,
    readonly methods: string[],
  ) {
    super(`Unknown method "${method}".`);
    this.name = "UnknownMethodError";
  }
}

function rejectWithReason(
  reject: (reason: unknown) => void,
  signal: AbortSignal,
): void {
  reject(signal.reason);
}

function rpcCodeOf(e: any): number {
  if (e instanceof UnknownMethodError || e?.name === "UnknownMethodError") {
    return JSONRPCErrorCode.MethodNotFound;
  }
  if (e instanceof CancelError || e?.name === "CancelError") {
    return RpcErrorCode.RequestCancelled;
  }
  if (isCliError(e)) {
    return RpcErrorCode.CliError;
  }
  return JSONRPCErrorCode.InternalError;
}

/** The JSON-RPC error object for an error a method threw. */
function toErrorObject(e: any): JSONRPCError {
  const data: ErrorData = {};
  if (typeof e?.name === "string") data.name = e.name;
  if (typeof e?.code === "string" || typeof e?.code === "number") {
    data.code = String(e.code);
  }
  if (typeof e?.hint === "string") data.hint = e.hint;
  if (e?.details !== undefined) data.details = e.details;
  const error: JSONRPCError = {
    code: rpcCodeOf(e),
    message: e?.message ?? String(e),
  };
  if (Object.keys(data).length > 0) error.data = data;
  return error;
}

/** The error response for a request whose method threw `e`. */
export function errorResponse(id: JSONRPCID, e: any): JSONRPCErrorResponse {
  return { jsonrpc: JSONRPC, id, error: toErrorObject(e) };
}

export interface RpcServerHooks {
  beforeInvocation: (
    params: unknown,
    context: RequestContext,
  ) => Promise<void> | void;
  beforeReceive: (context: ReceiveContext) => Promise<void> | void;
  afterReceive: (
    context: ReceiveContext,
    response: JSONRPCResponse,
  ) => Promise<void> | void;
}

export type ReceiveContext = Omit<RequestContext, "signal">;

/** Handles requests from RpcClient over a message port. */
export class RpcServer<
  MethodMap extends Record<keyof MethodMap, Method> = Record<string, Method>,
  NotificationMap extends Record<keyof NotificationMap, Method> = Record<
    string,
    Method
  >,
> {
  private readonly handlers = new Map<
    keyof MethodMap,
    MethodMap[keyof MethodMap]
  >();
  private readonly notificationHandlers = new Map<
    keyof NotificationMap,
    NotificationMap[keyof NotificationMap]
  >();
  private readonly runningRequests = new Map<JSONRPCID, AbortController>();
  private readonly hooks: {
    [K in keyof RpcServerHooks]: RpcServerHooks[K][];
  } = {
    beforeInvocation: [],
    beforeReceive: [],
    afterReceive: [],
  };

  private readonly server = new JSONRPCServer<ReceiveContext>({
    errorListener() {
      // ignore
    },
  });

  constructor(private readonly port: Port) {
    this.handleMessage = this.handleMessage.bind(this);
    this.respond = this.respond.bind(this);
    this.server.mapErrorToJSONRPCErrorResponse = errorResponse;
    // The library types this hook with its own generic, not the server's ServerParams
    this.server.handleMethodNotFound = this.respond as any;
  }

  initialize(): void {
    if ("addEventListener" in this.port) {
      this.port.addEventListener("message", this.handleMessage);
    } else {
      this.port.on("message", this.handleMessage);
    }
  }

  on<K extends keyof RpcServerHooks>(name: K, hook: RpcServerHooks[K]): void {
    this.hooks[name].push(hook);
  }

  /** Handles requests for `name`. Call `dispose` on the result to stop. */
  onRequest<K extends keyof MethodMap>(
    name: K,
    handler: MethodMap[K],
  ): Disposable {
    this.handlers.set(name, handler);
    this.server.addMethodAdvanced(String(name), this.respond);
    return {
      dispose: () => {
        if (this.handlers.get(name) === handler) {
          this.handlers.delete(name);
          this.server.removeMethod(String(name));
        }
      },
    };
  }

  /** Handles notifications for `name`. Call `dispose` on the result to stop. */
  onNotification<K extends keyof NotificationMap>(
    name: K,
    handler: NotificationMap[K],
  ): Disposable {
    this.notificationHandlers.set(name, handler);
    return {
      dispose: () => {
        if (this.notificationHandlers.get(name) === handler) {
          this.notificationHandlers.delete(name);
        }
      },
    };
  }

  unregisterAll(): void {
    for (const name of this.handlers.keys()) {
      this.server.removeMethod(String(name));
    }
    this.handlers.clear();
    this.notificationHandlers.clear();
  }

  cancel(id: JSONRPCID): void {
    this.runningRequests.get(id)?.abort(new CancelError(id));
  }

  cancelAll(message?: string): void {
    for (const [id, controller] of this.runningRequests) {
      controller.abort(new CancelError(id, message));
    }
  }

  private handleMessage(event: { data: any }): void {
    // A port can carry other traffic too, responses included: only requests and notifications are ours.
    if (!isMessage(event.data)) {
      return;
    }
    if (isRequest(event.data)) {
      this.handleRequest(event.data);
    } else {
      this.handleNotify(event.data);
    }
  }

  /**
   * Runs `request` in this process as if it had arrived on the port, hooks
   * included, and resolves with the handler's result or rejects with its
   * error. `signal` cancels it, as `cancel(request.id)` does.
   */
  async invoke(
    request: JSONRPCRequest,
    options: { signal?: AbortSignal; context?: ReceiveContext } = {},
  ): Promise<unknown> {
    const controller = new AbortController();
    const received = options.context ?? { request, startedAt: Date.now() };
    // The receive hooks hold the same object, so afterReceive sees what beforeInvocation set
    const context: RequestContext = Object.assign(received, {
      signal: controller.signal,
    });
    const caller = options.signal;
    const onCallerAbort = () => controller.abort(new CancelError(request.id));
    if (caller?.aborted) {
      onCallerAbort();
    } else {
      caller?.addEventListener("abort", onCallerAbort, { once: true });
    }
    try {
      for (const hook of this.hooks.beforeInvocation) {
        await hook(request.params, context);
      }
      controller.signal.throwIfAborted();
      this.runningRequests.set(request.id, controller);
      // The handler may ignore the signal, so stop waiting on it once aborted
      const cancelled = Promise.withResolvers<never>();
      controller.signal.addEventListener(
        "abort",
        rejectWithReason.bind(null, cancelled.reject, controller.signal),
        { once: true },
      );
      const handler = this.handlers.get(request.method as keyof MethodMap);
      if (!handler) {
        const methods = [...this.handlers.keys()].map(String);
        throw new UnknownMethodError(request.method, methods);
      }
      return await Promise.race([
        handler(request.params, context),
        cancelled.promise,
      ]);
    } finally {
      caller?.removeEventListener("abort", onCallerAbort);
      if (this.runningRequests.get(request.id) === controller) {
        this.runningRequests.delete(request.id);
      }
    }
  }

  private async respond(
    request: JSONRPCRequest,
    context: ReceiveContext,
  ): Promise<JSONRPCResponse> {
    const result = await this.invoke(request, { context });
    return successResponse(request.id, result);
  }

  /** Answers a request that arrived on the port through JSONRPCServer. */
  private async handleRequest(request: JSONRPCRequest): Promise<void> {
    const context: ReceiveContext = { request, startedAt: Date.now() };
    for (const hook of this.hooks.beforeReceive) {
      await hook(context);
    }
    const response = await this.server.receive(request, context);
    for (const hook of this.hooks.afterReceive) {
      await hook(context, response);
    }
    this.port.postMessage(response);
  }

  private handleNotify(notification: JSONRPCRequest): void {
    if (notification.method === "$/cancelRequest") {
      const cancel = notification as CancelNotification;
      this.cancel(cancel.params?.id);
      return;
    }
    const handler = this.notificationHandlers.get(
      notification.method as keyof NotificationMap,
    );
    handler?.(notification.params);
  }
}
