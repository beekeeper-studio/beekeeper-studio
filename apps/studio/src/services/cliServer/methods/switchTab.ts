import type { SwitchTabParams } from "@beekeeperstudio/client";
import type { McpTool } from "@beekeeperstudio/rpc";
import { z } from "zod";
import { connectionProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";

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
  tabId: z
    .number({ error: "A tab id is needed." })
    .describe("Id of the tab."),
});

export const switchTabTool: McpTool = {
  name: "switch_tab",
  title: "Switch tab",
  description:
    "Switch Beekeeper Studio to an open tab, by the id open_tab returned.",
  inputSchema: switchTabParamsSchema
    .omit({ token: true })
    .safeExtend({ connection: connectionProp.optional() }),
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
    title: "Switch tab",
  },
};
