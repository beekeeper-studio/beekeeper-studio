import { CancelError, CliError } from "./protocol";
import type {
  BuiltinNotificationMap,
  Method,
  Notification,
  Port,
  Reply,
  Request,
  RequestOptions,
} from "./protocol";

/**
 * Calls the methods a RpcServer registered, over any port that reaches
 * that renderer. Replies come back over the same port.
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
    name: K,
    args?: Parameters<MethodMap[K]>[0],
    options: RequestOptions = {},
  ): Promise<Awaited<ReturnType<MethodMap[K]>>> {
    const id = options.id ?? crypto.randomUUID();
    const { resolve, reject, promise } = Promise.withResolvers<any>();
    const onAbort = () => this.notify("$/cancel", { id });
    const onMessage = (event: { data: Reply }) => {
      const reply = event.data;

      if (reply?.type !== "reply" && reply?.type !== "error") {
        return;
      }
      if (reply.id !== id) {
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

      if (reply.errorName === "CancelError") {
        reject(new CancelError(id, reply.error));
      } else if (reply.errorName === "CliError") {
        reject(
          new CliError(reply.errorCode, reply.error, {
            hint: reply.errorHint,
            details: reply.errorDetail,
          }),
        );
      } else if (reply.type === "error") {
        const error = new Error(reply.error);
        reject(Object.assign(error, { code: reply.errorCode }));
      } else {
        resolve(reply.data);
      }
    };

    if ("addEventListener" in this.port) {
      this.port.addEventListener("message", onMessage);
    } else {
      this.port.on("message", onMessage);
    }

    this.listenerCount++;
    options.signal?.addEventListener("abort", onAbort, { once: true });

    this.port.postMessage({ id, name, args } as Request);

    return promise;
  }

  notify<K extends keyof (NotificationMap & BuiltinNotificationMap) & string>(
    name: K,
    args: Parameters<(NotificationMap & BuiltinNotificationMap)[K]>[0],
  ): void {
    this.port.postMessage({
      name,
      args,
    } as Notification);
  }

  getListenerCount() {
    return this.listenerCount;
  }
}
