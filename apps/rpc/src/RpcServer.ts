import { CancelError, isRequest } from "./protocol";
import type {
  Disposable,
  CancelNotification,
  RequestContext,
  Method,
  Notification,
  Port,
  Reply,
  Request,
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

function errorReply(id: string, e: any): Reply {
  return {
    id,
    type: "error",
    error: e?.message ?? String(e),
    errorName: e?.name,
    errorCode: e?.code,
    errorHint: e?.hint,
    errorDetail: e?.details,
  };
}

export interface RpcServerHooks {
  beforeRequest: (
    args: unknown,
    context: RequestContext,
  ) => Promise<void> | void;
  /** Wraps the handler. Call `next` to run it (and any inner hooks); return what it should resolve to. */
  aroundRequest: (
    args: unknown,
    context: RequestContext,
    next: () => Promise<unknown>,
  ) => Promise<unknown> | unknown;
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
  private readonly runningRequests = new Map<string, AbortController>();
  private readonly hooks: {
    [K in keyof RpcServerHooks]: RpcServerHooks[K][];
  } = {
    beforeRequest: [],
    aroundRequest: [],
  };

  constructor(private readonly port: Port) {
    this.handleMessage = this.handleMessage.bind(this);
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
    return {
      dispose: () => {
        if (this.handlers.get(name) === handler) {
          this.handlers.delete(name);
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
    this.handlers.clear();
    this.notificationHandlers.clear();
  }

  cancel(id: string): void {
    this.runningRequests.get(id)?.abort(new CancelError(id));
  }

  cancelAll(message?: string): void {
    for (const [id, controller] of this.runningRequests) {
      controller.abort(new CancelError(id, message));
    }
  }

  private handleMessage(event: { data: any }): void {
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
    request: Request,
    options: { signal?: AbortSignal } = {},
  ): Promise<unknown> {
    const controller = new AbortController();
    const context: RequestContext = {
      signal: controller.signal,
      request,
      startedAt: Date.now(),
    };
    const caller = options.signal;
    const onCallerAbort = () => controller.abort(new CancelError(request.id));
    if (caller?.aborted) {
      onCallerAbort();
    } else {
      caller?.addEventListener("abort", onCallerAbort, { once: true });
    }
    try {
      for (const hook of this.hooks.beforeRequest) {
        await hook(request.args, context);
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
      const handler = this.handlers.get(request.name as keyof MethodMap);
      if (!handler) {
        const methods = [...this.handlers.keys()].map(String);
        throw new UnknownMethodError(request.name, methods);
      }
      // The first hook registered is the outermost.
      const run = this.hooks.aroundRequest.reduceRight<() => Promise<unknown>>(
        (next, hook) => async () => hook(request.args, context, next),
        async () => handler(request.args, context),
      );
      return await Promise.race([run(), cancelled.promise]);
    } finally {
      caller?.removeEventListener("abort", onCallerAbort);
      if (this.runningRequests.get(request.id) === controller) {
        this.runningRequests.delete(request.id);
      }
    }
  }

  /** Runs a request that arrived on the port and posts its result or error back. */
  private async handleRequest(request: Request): Promise<void> {
    try {
      const data = await this.invoke(request);
      const reply: Reply = { id: request.id, type: "reply", data };
      this.port.postMessage(reply);
    } catch (e) {
      this.port.postMessage(errorReply(request.id, e));
    }
  }

  private handleNotify(notification: Notification): void {
    if (notification.name === "$/cancel") {
      const cancel = notification as CancelNotification;
      this.cancel(cancel.args.id);
      return;
    }
    const handler = this.notificationHandlers.get(
      notification.name as keyof NotificationMap,
    );
    handler?.(notification.args);
  }
}
