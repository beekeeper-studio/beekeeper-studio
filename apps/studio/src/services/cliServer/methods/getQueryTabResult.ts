import {
  CliError,
  type QueryTabResult,
  type QueryTabResultParams,
} from "@/cli/protocol";
import { z } from "zod";
import { tabIdProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";
import { findQueryTab } from "../helpers";
import { toJsonValue } from "./executeQuery";
import type { McpTool } from "@beekeeperstudio/rpc";
import { connectionProp, tabIdProp } from "../mcpHelpers";

export const getQueryTabResultParamsSchema = z.object({
  token: tokenProp,
  tabId: tabIdProp,
  selected: z.boolean().optional(),
});

/** The shown result of a query tab, or only the cells the user selected. */
export async function getQueryTabResult(
  params: QueryTabResultParams,
  context: CliRequestContext,
): Promise<QueryTabResult> {
  const tabs = await context.state.rendererClient.request("tabs/list", {});
  const tab = tabs.find((t) => t.id === params.tabId);
  if (tab?.tabType !== "query") {
    throw new CliError(
      "NOT_FOUND",
      `No open query tab with id ${params.tabId}. List the open tabs to see their ids.`,
    );
  }

  const result = await context.state.rendererClient.request(
    "tabQueryEditor/{tabId}/getResult",
    { tabId: params.tabId, selected: params.selected ?? false },
  );

  return {
    tabId: params.tabId,
    ...result,
    ranges: result.ranges.map((range) => ({
      columns: range.columns,
      rows: range.rows.map((row) => row.map(toJsonValue)),
    })),
  };
}

export const getQueryTabResultParamsSchema = z.object({
  token: tokenProp,
  tabId: tabIdProp,
  selected: z.boolean().optional(),
});

export const getQueryTabResultTool: McpTool = {
  name: "get_query_tab_result",
  title: "Get a query tab's result",
  description:
    "Get the result shown in a query tab's result table, or only the cells the user selected in it.",
  inputSchema: getQueryTabResultParamsSchema
    .safeExtend({
      tabId: tabIdProp,
      selected: z
        .boolean()
        .describe("Only the cells the user selected. Defaults to false.")
        .optional(),
      connection: connectionProp,
    })
    .strict(),
  annotations: {
    readOnlyHint: true,
    openWorldHint: false,
    title: "Get a query tab's result",
  },
};
