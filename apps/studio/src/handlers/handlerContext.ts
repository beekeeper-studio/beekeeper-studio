import { PluginManager } from "@/services/plugin";
import { ThemeManager } from "@/services/theme/ThemeManager";
import { SocketServerPort } from "@beekeeperstudio/rpc/internal";
import { CliServer } from "@/services/cliServer/CliServer";

class Context {
  pluginManager: PluginManager;
  themeManager: ThemeManager;
  cliSocket: SocketServerPort;
  cliServer: CliServer;
  cliLogFilePath: string;
}

/** State shared across all renderer sessions in the utility process */
export const context = new Context();
