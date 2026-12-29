import type { UpdateTabParams } from "@beekeeperstudio/client";
import { z } from "zod";
import { tabIdProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";
import { findQueryTab } from "../helpers";

export async function updateTab(
  params: UpdateTabParams,
  context: CliRequestContext,
): Promise<void> {
  const tab = await findQueryTab(context, params.tabId);
  await context.state.rendererClient.request("tabs/update", {
    tabId: tab.id,
    sql: params.sql,
  });
}

export const updateTabParamsSchema = z.object({
  token: tokenProp,
  tabId: tabIdProp,
  sql: z
    .string({ error: "update needs the new SQL for the tab." })
    .describe("New SQL for the query tab's editor. It is not run or saved."),
});
