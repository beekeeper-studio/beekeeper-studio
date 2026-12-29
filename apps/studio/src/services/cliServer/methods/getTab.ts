import type { TabParams, TabResult } from "@beekeeperstudio/client";
import { z } from "zod";
import { tabIdProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";
import { findOpenTab } from "../helpers";

export async function getTab(
  params: TabParams,
  context: CliRequestContext,
): Promise<TabResult> {
  return { tab: await findOpenTab(context, params.tabId) };
}

export const getTabParamsSchema = z.object({
  token: tokenProp,
  tabId: tabIdProp,
});
