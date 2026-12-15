import {
  CliError,
  type Tab,
  type TableFilterInput,
  type TabParams,
  type TabResult,
} from "@beekeeperstudio/client";
import type { McpTool } from "@beekeeperstudio/rpc";
import { z } from "zod";
import { connectionProp, tabIdProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";
import { toTabSummary } from "../helpers";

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
    throw new CliError("NOT_FOUND", `No open tab with id ${params.tabId}.`, {
      hint: "Run `bks tab list` to see the open tabs.",
      mcpHint: "Call `list_tabs` to see the open tabs.",
    });
  }

  const result: Tab = toTabSummary(tab);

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
    result.sql = sql ?? "";
  }

  return { tab: result };
}

export const getTabParamsSchema = z.object({
  token: tokenProp,
  tabId: tabIdProp,
});

export const getTabTool: McpTool = {
  name: "get_tab",
  title: "Get a tab",
  description:
    "Get an open tab, with the SQL in a query tab's editor or the filters of a table tab.",
  inputSchema: getTabParamsSchema
    .omit({ token: true })
    .safeExtend({ connection: connectionProp.optional() }),
  annotations: {
    readOnlyHint: true,
    openWorldHint: false,
    title: "Get a tab",
  },
};
