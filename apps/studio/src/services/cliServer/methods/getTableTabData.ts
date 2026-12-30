import {
  CliError,
  type QueryTabResultParams,
  type TableTabData,
} from "@/cli/protocol";
import { z } from "zod";
import { tabIdProp, tokenProp } from "@/cli/params";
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
    throw new CliError(
      "NOT_FOUND",
      `No open table tab with id ${params.tabId}. List the open tabs to see their ids.`,
    );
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
