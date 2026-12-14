import type {
  QueryTabResult,
  QueryTabResultParams,
} from "@beekeeperstudio/client";
import { z } from "zod";
import type { CliRequestContext } from "../types";
import { findQueryTab, tabIdSchema } from "../helpers";
import { toJsonValue } from "./executeQuery";
import type { McpTool } from "@beekeeperstudio/rpc";
import { connectionProp, tabIdProp } from "../mcpHelpers";

/** The shown result of a query tab, or only the cells the user selected. */
export async function getQueryTabResult(
  params: QueryTabResultParams,
  context: CliRequestContext,
): Promise<QueryTabResult> {
  const tab = await findQueryTab(context, Number(params.tabId));
  const result = await context.state.rendererClient.request(
    "tabQueryEditor/{tabId}/getResult",
    { tabId: tab.id, selected: params.selected ?? false },
  );
  return {
    tabId: tab.id,
    ...result,
    ranges: result.ranges.map((range) => ({
      columns: range.columns,
      rows: range.rows.map((row) => row.map(toJsonValue)),
    })),
  };
}

export const getQueryTabResultParamsSchema = z.object({
  tabId: tabIdSchema,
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
