import type { SwitchTabParams } from "@beekeeperstudio/client";
import { z } from "zod";
import { tabIdProp, tokenProp } from "@/cli/params";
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
  token: tokenProp,
  tabId: tabIdProp,
});
