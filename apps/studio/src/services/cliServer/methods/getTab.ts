import {
  CliError,
  type TableFilterInput,
  type TabParams,
  type TabResult,
} from "@/cli/protocol";
import { z } from "zod";
import { tabIdProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";
import { normalizeTab } from "../helpers";

export const getTabParamsSchema = z.object({
  token: tokenProp,
  tabId: tabIdProp,
});

export async function getTab(
  params: TabParams,
  context: CliRequestContext,
): Promise<TabResult> {
  const tabs = await context.state.rendererClient.request("tabs/list", {});
  const tab = tabs.find((t) => t.id === params.tabId);
  if (!tab) {
    throw new CliError(
      "NOT_FOUND",
      `No open tab with id ${params.tabId}. List the open tabs to see their ids.`,
    );
  }

  const result = normalizeTab(tab);

  if (tab.tabType === "table" && tab.filters) {
    // A raw condition is stored as a JSON string, builder rows as one row or a list.
    let filters: unknown = null;
    try {
      filters = JSON.parse(tab.filters);
    } catch {
      filters = null;
    }
    if (typeof filters === "string" || Array.isArray(filters)) {
      result.filters = filters as TableFilterInput;
    } else if (filters && typeof filters === "object") {
      result.filters = [filters] as TableFilterInput;
    }
  }

  if (tab.tabType === "query") {
    // A tab that was never shown has not loaded its saved query's text yet.
    let sql = tab.unsavedQueryText;
    if (sql == null && tab.queryId) {
      const query = await context.appdb.FavoriteQuery.createQueryBuilder("q")
        .addSelect("q.text")
        .where("q.id = :id", { id: tab.queryId })
        .getOne();
      sql = query?.text;
    }
    return { tab: { ...result, type: "query", sql: sql ?? "" } };
  }

  return { tab: result };
}
