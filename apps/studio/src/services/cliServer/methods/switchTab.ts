import { CliError, type SwitchTabParams } from "@beekeeperstudio/rpc";
import type { CliRequestContext } from "../types";

import { simpleMcpTool, connectionProperty } from "../mcp/toolShared";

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

export const switchTabTool = simpleMcpTool({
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
  handle: (args, context) =>
    switchTab({ ...args, tabId: args.tab_id }, context),
});
