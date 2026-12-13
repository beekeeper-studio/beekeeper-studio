import type { SwitchTabParams } from "@/cli/protocol";
import { z } from "zod";
import { tabIdProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";
import type { McpTool } from "@beekeeperstudio/rpc";
import {
  connectionProperty,
} from "../mcp/toolShared";

export const switchTabParamsSchema = z.object({
  token: tokenProp,
  tabId: tabIdProp,
});

export async function switchTab(
  params: SwitchTabParams,
  context: CliRequestContext,
): Promise<void> {
  await context.state.rendererClient.request("coreTabs/switchTab", {
    tabId: params.tabId,
  });
}

export const switchTabParamsSchema = z.object({
  token: tokenProp,
  tabId: tabIdProp,
});

export const switchTabTool: McpTool = {
  name: "switch_tab",
  title: "Switch tab",
  description:
    "Switch Beekeeper Studio to an open tab, by the id open_tab returned.",
  inputSchema: switchTabParamsSchema
    .safeExtend({ connection: connectionProperty })
    .strict(),
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
    title: "Switch tab",
  },
};
