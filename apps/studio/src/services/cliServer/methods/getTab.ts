import type { TabParams, TabResult } from "@/cli/protocol";
import { z } from "zod";
import { tabIdProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";
import { findOpenTab } from "../helpers";

export const getTabParamsSchema = z.object({
  token: tokenProp,
  tabId: tabIdProp,
});

export async function getTab(
  params: TabParams,
  context: CliRequestContext,
): Promise<TabResult> {
  return { tab: await findOpenTab(context, params.tabId) };
}
