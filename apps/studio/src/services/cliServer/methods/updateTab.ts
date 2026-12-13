import type { UpdateTabParams } from "@beekeeperstudio/client";
import { z } from "zod";
import type { CliRequestContext } from "../types";
import { findQueryTab, tabIdSchema } from "../helpers";

export async function updateTab(
  params: UpdateTabParams,
  context: CliRequestContext,
): Promise<void> {
  const tab = await findQueryTab(context, Number(params.tabId));
  await context.state.rendererClient.request("coreTabs/updateTab", {
    tabId: tab.id,
    sql: params.sql,
  });
}

export const updateTabParamsSchema = z.object({
  tabId: tabIdSchema,
  sql: z
    .string({ error: "update needs the new SQL for the tab." })
    .describe("New SQL for the query tab's editor. It is not run or saved."),
});
