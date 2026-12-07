import { CliError, type CallContext, type Port } from "@beekeeperstudio/rpc";
import { RpcServer } from "@beekeeperstudio/rpc/internal";

interface CliServerOptions {
  bksConfig: { cliSystem: { disabled: boolean } };
  port: Port;
}

/** The socket server for bks. Refuses every call while the CLI is switched off, so bks can say so instead of finding nothing to talk to. */
export class CliServer extends RpcServer {
  private readonly bksConfig: CliServerOptions["bksConfig"];

  constructor(options: CliServerOptions) {
    super(options.port);

    this.bksConfig = options.bksConfig;
  }

  register(name: string, handler: (args: any, context: CallContext) => unknown): void {
    super.register(name, (args: any, context: CallContext) => {
      if (this.bksConfig.cliSystem.disabled) {
        throw new CliError("CLI_DISABLED", "The CLI is switched off in Beekeeper Studio.", {
          hint: "Turn on Enable CLI in Beekeeper Studio: click the CLI icon at the bottom left, or open File > Config > CLI.",
        });
      }
      return handler(args, context);
    });
  }
}
