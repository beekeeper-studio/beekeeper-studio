import {
  CliError,
  type CloseTabResult,
  type TabParams,
} from "@beekeeperstudio/client";
import { z } from "zod";
import { tabIdProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";
import { LIST_TABS_HINT } from "../helpers";

export async function closeTab(
  params: TabParams,
  context: CliRequestContext,
): Promise<CloseTabResult> {
  const exists = await context.state.rendererClient.request("tabs/exists", {
    tabId: params.tabId,
  });
  if (!exists) {
    throw new CliError("NOT_FOUND", `No open tab with id ${params.tabId}.`, {
      hint: LIST_TABS_HINT,
    });
  }
  const closed = await context.state.rendererClient.request(
    "coreTabs/closeTab",
    { tabId: params.tabId },
  );
  return { closed };
}

export const closeTabParamsSchema = z.object({
  token: tokenProp,
  tabId: tabIdProp,
});
