import type { Methods, RequestOptions } from "./protocol";
import { RpcClient } from "./RpcClient";
import { SocketClientPort } from "./SocketClientPort";
import { defaultCliSocketPath } from "./socketPath";

export const CLI_EXIT_OK = 0;
export const CLI_EXIT_ERROR = 1;
export const CLI_EXIT_USAGE = 2;

const CONNECT_ERROR_CODE =
  /^(ENOENT|ECONNREFUSED|EACCES|ENOTSOCK|EPIPE|ECONNRESET)$/;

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
    this.notify("$/cancel", { id });
  }

  override async request<K extends keyof Methods & string>(
    name: K,
    params?: Parameters<Methods[K]>[0],
    options: RequestOptions = {},
  ): Promise<Awaited<ReturnType<Methods[K]>>> {
    try {
      return await super.request(name, params, options);
    } catch (error) {
      if (CONNECT_ERROR_CODE.test((error as any)?.code ?? "")) {
        this.options.onConnectError?.(error);
      }
      throw error;
    }
  }
}
