import type {
  QueryTabResult,
  QueryTabResultParams,
} from "@beekeeperstudio/client";
import { z } from "zod";
import { tabIdProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";
import { findQueryTab } from "../helpers";
import { toJsonValue } from "./executeQuery";

/** The shown result of a query tab, or only the cells the user selected. */
export async function getQueryTabResult(
  params: QueryTabResultParams,
  context: CliRequestContext,
): Promise<QueryTabResult> {
  const tab = await findQueryTab(context, params.tabId);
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
  token: tokenProp,
  tabId: tabIdProp,
  selected: z.boolean().optional(),
});
