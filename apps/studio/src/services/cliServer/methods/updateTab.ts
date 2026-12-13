import type { UpdateTabParams } from "@beekeeperstudio/client";
import { z } from "zod";
import type { CliRequestContext } from "../types";
import { findQueryTab, tabIdSchema } from "../helpers";
import type { McpTool } from "@beekeeperstudio/rpc";
import { connectionProp, tabIdProp } from "../mcp/toolShared";

export async function updateTab(
  params: UpdateTabParams,
  context: CliRequestContext,
): Promise<void> {
  const tab = await findQueryTab(context, Number(params.tabId));
  await context.state.rendererClient.request("tabs/update", {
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

export const updateTabTool: McpTool = {
  name: "update_tab",
  title: "Update a query tab",
  description:
    "Replace the SQL in an open query tab's editor. The SQL is not run or saved.",
  inputSchema: updateTabParamsSchema
    .safeExtend({ tabId: tabIdProp, connection: connectionProp })
    .strict(),
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
    title: "Update a query tab",
  },
};
