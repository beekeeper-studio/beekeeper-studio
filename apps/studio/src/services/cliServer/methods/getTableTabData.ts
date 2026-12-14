import type {
  QueryTabResultParams,
  TableTabData,
} from "@beekeeperstudio/client";
import { z } from "zod";
import type { CliRequestContext } from "../types";
import { findTableTab, tabIdSchema } from "../helpers";
import { toJsonValue } from "./executeQuery";

/** The rows a table tab shows, or only the cells the user selected. */
export async function getTableTabData(
  params: QueryTabResultParams,
  context: CliRequestContext,
): Promise<TableTabData> {
  const tab = await findTableTab(context, Number(params.tabId));
  const data = await context.state.rendererClient.request(
    "tableTable/{tabId}/getData",
    { tabId: tab.id, selected: params.selected ?? false },
  );
  return {
    tabId: tab.id,
    ranges: data.ranges.map((range) => ({
      columns: range.columns,
      rows: range.rows.map((row) => row.map(toJsonValue)),
    })),
  };
}

export const getTableTabDataParamsSchema = z.object({
  tabId: tabIdSchema,
  selected: z.boolean().optional(),
});
