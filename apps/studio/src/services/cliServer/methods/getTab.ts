import type { TabParams, TabResult } from "@beekeeperstudio/client";
import { z } from "zod";
import type { CliRequestContext } from "../types";
import { findOpenTab, tabIdSchema } from "../helpers";

export async function getTab(
  params: TabParams,
  context: CliRequestContext,
): Promise<TabResult> {
  return { tab: await findOpenTab(context, Number(params.tabId)) };
}

export const getTabParamsSchema = z.object({ tabId: tabIdSchema });
