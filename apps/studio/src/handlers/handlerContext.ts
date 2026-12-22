import { PluginManager } from "@/services/plugin";
import { ThemeManager } from "@/services/theme/ThemeManager";
import type { AgentBridge } from "@/services/agent";

class Context {
  pluginManager: PluginManager;
  themeManager: ThemeManager;
  agentBridge: AgentBridge;
}

/** State shared across all renderer sessions in the utility process */
export const context = new Context();
