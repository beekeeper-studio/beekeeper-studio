import type {
  QueryTabResult,
  SelectRangeParams,
} from "@beekeeperstudio/client";
import { z } from "zod";
import type { CliRequestContext } from "../types";
import { findQueryTab, tabIdSchema } from "../helpers";
import { toJsonValue } from "./executeQuery";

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
