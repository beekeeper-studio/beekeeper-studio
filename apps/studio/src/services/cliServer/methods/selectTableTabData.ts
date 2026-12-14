import type {
  SelectRangeParams,
  TableTabData,
} from "@beekeeperstudio/client";
import { z } from "zod";
import type { CliRequestContext } from "../types";
import { findTableTab, tabIdSchema } from "../helpers";
import { toJsonValue } from "./executeQuery";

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
