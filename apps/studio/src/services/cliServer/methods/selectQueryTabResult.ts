import type {
  QueryTabResult,
  SelectRangeParams,
} from "@beekeeperstudio/client";
import { z } from "zod";
import type { CliRequestContext } from "../types";
import { findQueryTab, tabIdSchema } from "../helpers";
import { toJsonValue } from "./executeQuery";
import type { McpTool } from "@beekeeperstudio/rpc";
import { connectionProp, tabIdProp } from "../mcp/toolShared";

/** Selects cells in a query tab's shown result, and returns them. */
export async function selectQueryTabResult(
  params: SelectRangeParams,
  context: CliRequestContext,
): Promise<QueryTabResult> {
  const tab = await findQueryTab(context, Number(params.tabId));
  const result = await context.state.rendererClient.request(
    "tabQueryEditor/{tabId}/selectRange",
    {
      tabId: tab.id,
      fromRow: params.fromRow,
      toRow: params.toRow,
      columns: params.columns,
    },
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

export const selectQueryTabResultParamsSchema = z.object({
  tabId: tabIdSchema,
  fromRow: z.int().min(1),
  toRow: z.int().min(1),
  columns: z.array(z.string()).min(1).optional(),
});

export const selectQueryTabResultTool: McpTool = {
  name: "select_query_tab_result",
  title: "Select cells in a query tab's result",
  description:
    "Select rows and columns in a query tab's shown result, so the user sees them highlighted. Replaces the user's selection and returns the selected cells.",
  inputSchema: selectQueryTabResultParamsSchema
    .safeExtend({
      tabId: tabIdProp,
      fromRow: z.int().min(1).describe("1-based position of the first row."),
      toRow: z.int().min(1).describe("1-based position of the last row."),
      columns: z
        .array(z.string())
        .min(1)
        .describe(
          "Column names. The selection spans from the first to the last. Every column when left out.",
        )
        .optional(),
      connection: connectionProp,
    })
    .strict(),
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    openWorldHint: false,
    title: "Select cells in a query tab's result",
  },
};
