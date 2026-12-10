import { CliError, type SwitchTabParams } from "@beekeeperstudio/rpc";
import type { CliRequestContext } from "../types";

import { type McpTool, connectionProperty } from "../mcp/toolShared";

export async function switchTab(
  params: SwitchTabParams,
  context: CliRequestContext,
): Promise<void> {
  if (!params.tabId) {
    throw new CliError("USAGE", "switch-tab needs the id of a tab.");
  }
  await context.state.rendererClient.request("coreTabs/switchTab", {
    tabId: params.tabId,
  });
}

export const switchTabTool: McpTool = {
  name: "switch_tab",
  title: "Switch tab",
  description:
    "Switch Beekeeper Studio to an open tab, by the id open_tab returned.",
  inputSchema: {
    type: "object",
    properties: {
      connection: connectionProperty,
      tab_id: { type: "integer", minimum: 1, description: "Id of the tab." },
    },
    required: ["tab_id"],
    additionalProperties: false,
  },
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
    title: "Switch tab",
  },
  async run(session, args, context) {
    await session.run(args.connection, context, "switchTab", {
      tabId: args.tab_id,
    });
    return `Switched to tab ${args.tab_id}.`;
  },
};
