import { PluginManager } from "@/services/plugin";
import { ThemeManager } from "@/services/theme/ThemeManager";
import { RpcServer, SocketServerPort } from "@beekeeperstudio/rpc/internal";
import { UtilityApi } from "@/services/UtilityApi";

class Context {
  utilityApi: UtilityApi;
  pluginManager: PluginManager;
  themeManager: ThemeManager;
  cliSocket: SocketServerPort;
  cliServer: RpcServer;
}

/** State shared across all renderer sessions in the utility process */
export const context = new Context();
