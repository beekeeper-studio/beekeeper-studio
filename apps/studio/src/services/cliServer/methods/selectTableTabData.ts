import type {
  SelectRangeParams,
  TableTabData,
} from "@beekeeperstudio/client";
import { z } from "zod";
import type { CliRequestContext } from "../types";
import { findTableTab, tabIdSchema } from "../helpers";
import { toJsonValue } from "./executeQuery";
import type { McpTool } from "@beekeeperstudio/rpc";
import { connectionProp, tabIdProp } from "../mcp/toolShared";

/** Selects cells in the rows a table tab shows, and returns them. */
export async function selectTableTabData(
  params: SelectRangeParams,
  context: CliRequestContext,
): Promise<TableTabData> {
  const tab = await findTableTab(context, Number(params.tabId));
  const data = await context.state.rendererClient.request(
    "tableTable/{tabId}/selectRange",
    {
      tabId: tab.id,
      fromRow: params.fromRow,
      toRow: params.toRow,
      columns: params.columns,
    },
  );
  return {
    tabId: tab.id,
    ranges: data.ranges.map((range) => ({
      columns: range.columns,
      rows: range.rows.map((row) => row.map(toJsonValue)),
    })),
  };
}

export const selectTableTabDataParamsSchema = z.object({
  tabId: tabIdSchema,
  fromRow: z.int().min(1),
  toRow: z.int().min(1),
  columns: z.array(z.string()).min(1).optional(),
});

export const selectTableTabDataTool: McpTool = {
  name: "select_table_tab_data",
  title: "Select cells in a table tab",
  description:
    "Select rows and columns in the rows a table tab shows, so the user sees them highlighted. Replaces the user's selection and returns the selected cells.",
  inputSchema: selectTableTabDataParamsSchema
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
    title: "Select cells in a table tab",
  },
};
