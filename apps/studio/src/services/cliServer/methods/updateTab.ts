import { CliError, type UpdateTabParams } from "@/cli/protocol";
import { z } from "zod";
import { tabIdProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";
import { findQueryTab, tabIdSchema } from "../helpers";
import type { McpTool } from "@beekeeperstudio/rpc";
import { connectionProp, tabIdProp } from "../mcp/toolShared";

export const updateTabParamsSchema = z.object({
  token: tokenProp,
  tabId: tabIdProp,
  sql: z
    .string({ error: "update needs the new SQL for the tab." })
    .describe("New SQL for the query tab's editor. It is not run or saved."),
});

export async function updateTab(
  params: UpdateTabParams,
  context: CliRequestContext,
): Promise<void> {
  const tabs = await context.state.rendererClient.request("tabs/list", {});
  const tab = tabs.find((t) => t.id === params.tabId);
  if (tab?.tabType !== "query") {
    throw new CliError(
      "NOT_FOUND",
      `No open query tab with id ${params.tabId}. List the open tabs to see their ids.`,
    );
  }
  await context.state.rendererClient.request("tabs/update", {
    tabId: params.tabId,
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
