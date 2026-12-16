import {
  CliError,
  type RunQueryTabParams,
  type RunQueryTabResult,
} from "@beekeeperstudio/client";
import type { McpTool } from "@beekeeperstudio/rpc";
import { z } from "zod";
import { connectionProp, tabIdProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";

export const runQueryTabParamsSchema = z.object({
  token: tokenProp,
  tabId: tabIdProp,
});

export const runQueryTabTool: McpTool = {
  name: "run_query_tab",
  title: "Run a query tab",
  description:
    "Run the SQL in an open query tab, so the user sees the results in Beekeeper Studio. Returns how the run went, not the rows. Runs only the statement types this client was approved for.",
  inputSchema: runQueryTabParamsSchema
    .omit({ token: true })
    .safeExtend({ connection: connectionProp.optional() }),
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    openWorldHint: false,
    title: "Run a query tab",
  },
};

/**
 * Runs a query tab in the app, so the user sees the results there. The client
 * only learns how the run went, never the rows.
 */
export async function runQueryTab(
  params: RunQueryTabParams,
  context: CliRequestContext,
): Promise<RunQueryTabResult> {
  const tabs = await context.state.rendererClient.request("tabs/list", {});
  const tab = tabs.find((t) => t.id === params.tabId);
  if (tab?.tabType !== "query") {
    throw new CliError("NOT_FOUND", `No open query tab with id ${params.tabId}.`, {
      hint: "Run `bks tab list` to see the open tabs.",
      mcpHint: "Call `list_tabs` to see the open tabs.",
    });
  }

  // A tab that was never shown has not loaded its saved query's text yet.
  let sql = tab.unsavedQueryText;
  if (sql == null && tab.queryId) {
    const query = await context.appdb.FavoriteQuery.createQueryBuilder("q")
      .addSelect("q.text")
      .where("q.id = :id", { id: tab.queryId })
      .getOne();
    sql = query?.text;
  }
  if (!sql?.trim()) {
    throw new CliError("QUERY_FAILED", `Tab ${params.tabId} has no SQL to run.`, {
      hint: "Put SQL in it first with `bks query-tab update`.",
    });
  }

  // The tab runs with the same permissions as executeQuery.
  const check = context.queryPermissionChecker.check(sql);
  if (check.permission === "deny") {
    throw new CliError(
      "NOT_PERMITTED",
      `Denied because it contains ${check.needs.join(", ")} statements.`,
      { details: { statements: check.statements } },
    );
  }

  let editedSql: string | undefined;
  if (check.permission === "always-ask") {
    const answer = await context.state.rendererClient.confirmQuery(
      context.client.name,
      `run ${check.needs.join(", ")} statements`,
      sql,
      context.signal,
    );
    // The user's own edit runs without checks, the same as in a query tab.
    editedSql = answer.editedSql;
  }

  const outcome = await context.state.rendererClient.request(
    "tabQueryEditor/{tabId}/runAll",
    { tabId: params.tabId, sql: editedSql ?? sql },
    { signal: context.signal },
  );
  return { tabId: params.tabId, ...outcome, editedSql };
}
