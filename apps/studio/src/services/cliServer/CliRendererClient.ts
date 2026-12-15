import { CliError, type ActionAnswer } from "@beekeeperstudio/client";
import {
  RpcClient,
  isCancelError,
  type Port,
  type RequestOptions,
} from "@beekeeperstudio/rpc";
import { JSONRPCErrorException } from "json-rpc-2.0";
import type { State } from "@/handlers/handlerState";
import type { RendererMethods } from "@/lib/utility/RendererMethods";
import { connectionDisplayName } from "./helpers";

/** Asks a connection's window on behalf of a CLI request. Fails with a CliError the CLI can show. */
export class CliRendererClient extends RpcClient<RendererMethods> {
  constructor(
    port: Port,
    private readonly state: State,
  ) {
    super(port);
  }

  async request<K extends keyof RendererMethods & string>(
    method: K,
    params?: Parameters<RendererMethods[K]>[0],
    options: RequestOptions = {},
  ): Promise<Awaited<ReturnType<RendererMethods[K]>>> {
    const closed = this.state.cliRequestsAbort.signal;
    const signal = options.signal;

    try {
      return await super.request(method, params, {
        ...options,
        signal: signal ? AbortSignal.any([signal, closed]) : closed,
      });
    } catch (error) {
      if (closed.aborted) {
        throw new CliError(
          "CONNECTION_CLOSED",
          `The connection "${connectionDisplayName(this.state)}" was closed ` +
            "in Beekeeper Studio before the request was answered.",
          {
            hint: "Connect again in Beekeeper Studio, then run the command again.",
            mcpHint: "Connect again in Beekeeper Studio, then call the tool again.",
          },
        );
      }
      // The window cancels what it was asked when it closes, which is not the client giving up.
      if (isCancelError(error) && !signal?.aborted) {
        throw new CliError("APP_CLOSED", error.message, {
          hint: "Run the command again once Beekeeper Studio is open and connected.",
          mcpHint: "Call the tool again once Beekeeper Studio is open and connected.",
        });
      }
      // A JSON-RPC error keeps the thrown error's own code in data.code.
      const code = error instanceof JSONRPCErrorException ? error.data?.code : error.code;
      throw new CliError(code ?? "INTERNAL", error.message);
    }
  }

  /** Asks the user to allow running `sql`. Throws when they deny it. */
  async confirmQuery(
    clientName: string,
    action: string,
    sql: string,
    signal: AbortSignal,
  ): Promise<ActionAnswer> {
    let answer: ActionAnswer;
    try {
      answer = await this.request(
        "cli/confirmQuery",
        {
          clientName,
          connectionName: connectionDisplayName(this.state),
          action,
          sql,
        },
        { signal },
      );
    } catch (error) {
      if (!signal.aborted) {
        throw error;
      }
      answer = { allowed: false };
    }
    if (!answer.allowed) {
      throw new CliError(
        "ACTION_DENIED",
        `The request to ${action} was denied in Beekeeper Studio.`,
      );
    }
    return answer;
  }
}
