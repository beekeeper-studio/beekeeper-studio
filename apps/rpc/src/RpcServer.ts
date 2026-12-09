import { CancelError, isRequest } from "./protocol";
import type {
  CancelNotification,
  RequestContext,
  Method,
  Notification,
  Port,
  Reply,
  Request,
} from "./protocol";

/** Thrown by RpcServer.call when nothing is registered under the name. */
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

export interface RpcServerHooks {
  beforeCall: (args: unknown, context: RequestContext) => Promise<void> | void;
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
      beforeCall: [],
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

  register<K extends keyof MethodMap>(name: K, handler: MethodMap[K]): void {
    this.handlers.set(name, handler);
  }

  onNotify<K extends keyof NotificationMap>(
    name: K,
    handler: NotificationMap[K],
  ): void {
    this.notificationHandlers.set(name, handler);
  }

  unregisterAll(): void {
    this.handlers.clear();
  }

  unregister<K extends keyof MethodMap>(name: K, handler: MethodMap[K]): void {
    if (this.handlers.get(name) === handler) {
      this.handlers.delete(name);
    }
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
   * Runs the handler registered under the request's name with a context whose
   * signal `cancel(id)` aborts, and posts its result or error back.
   */
  private async handleRequest(request: Request): Promise<void> {
    const controller = new AbortController();
    try {
      const handler = this.handlers.get(request.name as keyof MethodMap);
      if (!handler) {
        const methods = [...this.handlers.keys()].map(String);
        throw new UnknownMethodError(request.name, methods);
      }
      this.runningRequests.set(request.id, controller);
      // The handler may ignore the signal, so stop waiting on it once aborted
      const cancelled = Promise.withResolvers<never>();
      controller.signal.addEventListener(
        "abort",
        rejectWithReason.bind(null, cancelled.reject, controller.signal),
        { once: true },
      );
      const context: RequestContext = {
        signal: controller.signal,
        request,
      };
      for (const hook of this.hooks.beforeCall) {
        await Promise.race([hook(request.args, context), cancelled.promise]);
      }
      const data = await Promise.race([
        handler(request.args, context),
        cancelled.promise,
      ]);
      const reply: Reply = { id: request.id, type: "reply", data };
      this.port.postMessage(reply);
    } catch (e) {
      const reply: Reply = {
        id: request.id,
        type: "error",
        error: e?.message ?? String(e),
        errorName: e?.name,
        errorCode: e?.code,
        errorHint: e?.hint,
        errorDetail: e?.details,
      };
      this.port.postMessage(reply);
    } finally {
      if (this.runningRequests.get(request.id) === controller) {
        this.runningRequests.delete(request.id);
      }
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
