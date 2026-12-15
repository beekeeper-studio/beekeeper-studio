import {
  CliError,
  type QueryTabResultParams,
  type TableTabData,
} from "@beekeeperstudio/client";
import type { McpTool } from "@beekeeperstudio/rpc";
import { z } from "zod";
import { connectionProp, tabIdProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";
import { toJsonValue } from "../helpers";

export const getTableTabDataParamsSchema = z.object({
  token: tokenProp,
  tabId: tabIdProp,
  selected: z.boolean().optional(),
});

/** The rows a table tab shows, or only the cells the user selected. */
export async function getTableTabData(
  params: QueryTabResultParams,
  context: CliRequestContext,
): Promise<TableTabData> {
  const tabs = await context.state.rendererClient.request("tabs/list", {});
  const tab = tabs.find((t) => t.id === params.tabId);
  if (tab?.tabType !== "table") {
    throw new CliError("NOT_FOUND", `No open table tab with id ${params.tabId}.`, {
      hint: "Run `bks tab list` to see the open tabs.",
      mcpHint: "Call `list_tabs` to see the open tabs.",
    });
  }

  const data = await context.state.rendererClient.request(
    "tableTable/{tabId}/getData",
    { tabId: params.tabId, selected: params.selected ?? false },
  );

  return {
    tabId: params.tabId,
    ranges: data.ranges.map((range) => ({
      columns: range.columns,
      rows: range.rows.map((row) => row.map(toJsonValue)),
    })),
  };
}

export const getTableTabDataParamsSchema = z.object({
  token: tokenProp,
  tabId: tabIdProp,
  selected: z
    .boolean()
    .describe("Only the cells the user selected. Defaults to false.")
    .optional(),
});

export const getTableTabDataTool: McpTool = {
  name: "get_table_tab_data",
  title: "Get a table tab's rows",
  description:
    "Get the columns and rows a table tab shows, or only the cells the user selected in it.",
  inputSchema: getTableTabDataParamsSchema
    .omit({ token: true })
    .safeExtend({ connection: connectionProp.optional() }),
  annotations: {
    readOnlyHint: true,
    openWorldHint: false,
    title: "Get a table tab's rows",
  },
};
