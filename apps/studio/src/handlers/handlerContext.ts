import { PluginManager } from "@/services/plugin";
import { ThemeManager } from "@/services/theme/ThemeManager";
import { SocketServerPort } from "@/lib/rpc";

class Context {
  pluginManager: PluginManager;
  themeManager: ThemeManager;
  cliSocket: SocketServerPort;
  cliLogFilePath: string;
}

/** State shared across all renderer sessions in the utility process */
export const context = new Context();
