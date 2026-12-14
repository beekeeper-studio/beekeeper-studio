import { RpcClient, SocketClientPort } from "@beekeeperstudio/rpc";
import type { RpcClientOptions } from "@beekeeperstudio/rpc";
import type { Methods } from "./protocol";

export interface ClientOptions extends RpcClientOptions {
  /** Defaults to the installed app's socket. */
  socketPath?: string;
}

export class Client extends RpcClient<Methods> {
  constructor(options: ClientOptions = {}) {
    super(new SocketClientPort(options.socketPath), options);
  }

  /** Tells the app to stop the request. */
  cancel(id: string): void {
    this.notify("$/cancelRequest", { id });
  }
}
