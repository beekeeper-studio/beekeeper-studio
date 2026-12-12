import type { SwitchTabParams } from "@beekeeperstudio/client";
import { z } from "zod";
import type { CliRequestContext } from "../types";

export async function switchTab(
  params: SwitchTabParams,
  context: CliRequestContext,
): Promise<void> {
  await context.state.rendererClient.request("coreTabs/switchTab", {
    tabId: params.tabId,
  });
}

export const switchTabParamsSchema = z.object({
  tabId: z
    .number({ error: "switch-tab needs the id of a tab." })
    .describe("Id of the tab."),
});
