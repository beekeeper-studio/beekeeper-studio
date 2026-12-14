import type { SelectedResult, TabParams } from "@beekeeperstudio/client";
import { z } from "zod";
import type { CliRequestContext } from "../types";
import { findQueryTab, tabIdSchema } from "../helpers";
import { toJsonValue } from "./executeQuery";

/** The cells the user selected in a query tab's result table. */
export async function getSelectedResult(
  params: TabParams,
  context: CliRequestContext,
): Promise<SelectedResult> {
  const tab = await findQueryTab(context, Number(params.tabId));
  const selected = await context.state.rendererClient.request(
    "tabQueryEditor/{tabId}/getSelectedResult",
    { tabId: tab.id },
  );
  return {
    tabId: tab.id,
    ...selected,
    ranges: selected.ranges.map((range) => ({
      columns: range.columns,
      rows: range.rows.map((row) => row.map(toJsonValue)),
    })),
  };
}

export const getSelectedResultParamsSchema = z.object({ tabId: tabIdSchema });
