import type { CloseTabResult, TabParams } from "@beekeeperstudio/client";
import { z } from "zod";
import type { CliRequestContext } from "../types";
import { findOpenTab, tabIdSchema } from "../helpers";

export async function closeTab(
  params: TabParams,
  context: CliRequestContext,
): Promise<CloseTabResult> {
  const tab = await findOpenTab(context, Number(params.tabId));
  const closed = await context.state.rendererClient.request(
    "coreTabs/closeTab",
    { tabId: tab.id },
  );
  return { closed };
}

export const closeTabParamsSchema = z.object({ tabId: tabIdSchema });
