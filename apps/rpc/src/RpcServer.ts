import {
  JSONRPC,
  JSONRPCErrorCode,
  JSONRPCServer,
  JSONRPCSuccessResponse,
  createJSONRPCErrorResponse,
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
} from "./protocol";
import type {
  Disposable,
  ErrorData,
  RequestContext,
  Method,
  Port,
} from "./protocol";

/** Thrown when nothing is registered under the requested method name. */
export class UnknownMethodError extends Error {
  constructor(
    readonly method: string,
    readonly methods: string[],
  ) {
    super(`Unknown method "${method}".`);
    this.name = "UnknownMethodError";
  }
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
  if (typeof e?.mcpHint === "string") data.mcpHint = e.mcpHint;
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
  beforeReceive: (context: RequestContext) => Promise<void> | void;
  afterReceive: (
    context: RequestContext,
    response: JSONRPCResponse,
  ) => Promise<void> | void;
}

export interface HandleRequestOptions {
  signal?: AbortSignal;
  /** Answers this request in place of the method's own handler, after the same hooks. */
  handler?: Method;
  /** Added to the context that hooks and the handler get. Nothing a caller sends ends up here. */
  context?: object;
}

interface RespondOptions {
  context: RequestContext;
  controller: AbortController;
  handler?: Method;
}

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

  private readonly server = new JSONRPCServer<RespondOptions>({
    errorListener() {
      // ignore
    },
  });

  constructor(protected readonly port: Port) {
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
      const request = event.data;
      this.handleRequest(request)
        .then((response) => this.port.postMessage(response))
        .catch(() =>
          this.port.postMessage(
            createJSONRPCErrorResponse(
              request.id,
              JSONRPCErrorCode.InternalError,
              "Internal error",
            ),
          ),
        );
    } else {
      this.handleNotification(event.data);
    }
  }

  private async respond(
    request: JSONRPCRequest,
    options: RespondOptions,
  ): Promise<JSONRPCSuccessResponse> {
    try {
      this.runningRequests.set(request.id, options.controller);
      for (const hook of this.hooks.beforeInvocation) {
        await hook(request.params, options.context);
      }
      options.controller.signal.throwIfAborted();
      const cancelled = Promise.withResolvers<never>();
      options.controller.signal.addEventListener(
        "abort",
        () => cancelled.reject(options.controller.signal.reason),
        { once: true },
      );
      const registered = this.handlers.get(request.method as keyof MethodMap);
      if (!registered) {
        const methods = [...this.handlers.keys()].map(String);
        throw new UnknownMethodError(request.method, methods);
      }
      const handler = options.handler ?? registered;
      const result = await Promise.race([
        handler(request.params, options.context),
        cancelled.promise,
      ]);
      return {
        jsonrpc: JSONRPC,
        id: request.id,
        result: result === undefined ? null : result,
      };
    } finally {
      if (this.runningRequests.get(request.id) === options.controller) {
        this.runningRequests.delete(request.id);
      }
    }
  }

  async handleRequest(
    request: JSONRPCRequest,
    options: HandleRequestOptions = {},
  ): Promise<JSONRPCResponse> {
    const controller = new AbortController();
    const context: RequestContext = {
      ...options.context,
      request,
      startedAt: Date.now(),
      signal: controller.signal,
    };
    const onCallerAbort = () => controller.abort(new CancelError(request.id));

    if (options.signal?.aborted) {
      onCallerAbort();
    } else {
      options.signal?.addEventListener("abort", onCallerAbort, { once: true });
    }

    try {
      for (const hook of this.hooks.beforeReceive) {
        await hook(context);
      }
      const response = await this.server.receive(request, {
        context,
        controller,
        handler: options.handler,
      });
      for (const hook of this.hooks.afterReceive) {
        await hook(context, response);
      }
      return response;
    } finally {
      options.signal?.removeEventListener("abort", onCallerAbort);
    }
  }

  private async handleNotification(notification: JSONRPCRequest) {
    if (notification.method === "$/cancelRequest") {
      this.cancel(notification.params?.id);
      return;
    }
    const handler = this.notificationHandlers.get(
      notification.method as keyof NotificationMap,
    );
    handler?.(notification.params);
  }
}
