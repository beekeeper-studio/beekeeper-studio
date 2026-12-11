import { CliError, type SwitchTabParams } from "@beekeeperstudio/rpc";
import type { CliRequestContext } from "../types";

import { z } from "zod";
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
  method: "switchTab",
  name: "switch_tab",
  title: "Switch tab",
  description:
    "Switch Beekeeper Studio to an open tab, by the id open_tab returned.",
  inputSchema: z.strictObject({
    connection: connectionProperty,
    tabId: z.int().min(1).describe("Id of the tab."),
  }),
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
    title: "Switch tab",
  },
};
