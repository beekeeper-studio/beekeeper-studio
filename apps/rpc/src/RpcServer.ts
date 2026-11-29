import { CancelError, CliError } from "./protocol";
import type {
  CallContext,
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

/** Handles requests from RpcClient over a message port. */
export class RpcServer<
  MethodMap extends Record<keyof MethodMap, Method> = Record<string, Method>,
> {
  private readonly handlers = new Map<
    keyof MethodMap,
    MethodMap[keyof MethodMap]
  >();
  private readonly runningRequests = new Map<string, AbortController>();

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

  register<K extends keyof MethodMap>(name: K, handler: MethodMap[K]): void {
    this.handlers.set(name, handler);
  }

  unregisterAll(): void {
    this.handlers.clear();
  }

  /** Removes the handler only if it is still the one registered under `name`. */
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

  /**
   * Runs the handler registered under `name` with `args` and a context whose
   * signal `cancel(id)` aborts.
   */
  private async call<K extends keyof MethodMap>(
    id: string,
    name: K,
    args: unknown,
    clientId: string,
    request?: Request,
  ): Promise<Awaited<ReturnType<MethodMap[K]>>> {
    const handler = this.handlers.get(name);
    if (!handler) {
      const methods = [...this.handlers.keys()].map(String);
      throw new UnknownMethodError(String(name), methods);
    }
    const controller = new AbortController();
    this.runningRequests.set(id, controller);
    // The handler may ignore the signal, so stop waiting on it once aborted
    const cancelled = Promise.withResolvers<never>();
    controller.signal.addEventListener(
      "abort",
      rejectWithReason.bind(null, cancelled.reject, controller.signal),
      { once: true },
    );
    const context: CallContext = {
      signal: controller.signal,
      request,
      clientId,
    };
    try {
      const result = await Promise.race([
        handler(args, context),
        cancelled.promise,
      ]);
      return result as Awaited<ReturnType<MethodMap[K]>>;
    } finally {
      this.runningRequests.delete(id);
    }
  }

  private handleMessage(event: { data: any }): void {
    if (event.data?.type === "request") {
      this.handleRequest(event.data.input, event.data.clientId);
    } else if (event.data?.type === "notification") {
      this.handleNotify(event.data.input, event.data.clientId);
    }
  }

  private async handleRequest(
    request: Request,
    clientId: string,
  ): Promise<void> {
    try {
      if (typeof clientId !== "string" || !clientId) {
        throw new CliError("USAGE", "Malformed request: expected a clientId.");
      }
      const name = request.name as keyof MethodMap;
      const data = await this.call(
        request.id,
        name,
        request.args,
        clientId,
        request,
      );
      const reply: Reply = { id: request.id, type: "reply", data };
      this.port.postMessage({ type: "response", input: reply });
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
      this.port.postMessage({ type: "response", input: reply });
    }
  }

  private async handleNotify(
    notification: Notification,
    clientId: string,
  ): Promise<void> {
    if (typeof clientId !== "string" || !clientId) {
      return;
    }
    if (notification.name === "$/cancel") {
      const args = notification.args as { id: string };
      this.cancel(args.id);
      return;
    }
    const name = notification.name as keyof MethodMap;
    try {
      await this.call(crypto.randomUUID(), name, notification.args, clientId);
    } catch (e) {
      console.error(`Notification ${notification.name} failed`, e);
    }
  }
}
