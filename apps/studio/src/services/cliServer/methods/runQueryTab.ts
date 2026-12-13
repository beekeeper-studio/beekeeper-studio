import {
  CliError,
  type RunQueryTabParams,
  type RunQueryTabResult,
} from "@beekeeperstudio/client";
import { z } from "zod";
import _ from "lodash";
import type { CliRequestContext } from "../types";
import { findQueryTab, tabIdSchema } from "../helpers";
import { authorizeQuery } from "./executeQuery";
import type { McpTool } from "@beekeeperstudio/rpc";
import { connectionProp, tabIdProp } from "../mcp/toolShared";

/**
 * Runs a query tab in the app, so the user sees the results there. The client
 * only learns how the run went, never the rows.
 */
export async function runQueryTab(
  params: RunQueryTabParams,
  context: CliRequestContext,
): Promise<RunQueryTabResult> {
  const tab = await findQueryTab(context, Number(params.tabId));
  const sql = tab.sql ?? "";
  if (!sql.trim()) {
    throw new CliError("QUERY_FAILED", `Tab ${tab.id} has no SQL to run.`, {
      hint: "Put SQL in it first with `bks query-tab update`.",
    });
  }
  // The tab runs with the same permissions as executeQuery.
  const { editedSql } = await authorizeQuery(context, sql);
  const outcome = await context.state.rendererClient.request(
    "tabQueryEditor/{tabId}/runAll",
    { tabId: tab.id, sql: editedSql ?? sql },
    { signal: context.signal },
  );
  return _.omitBy(
    { tabId: tab.id, ...outcome, editedSql },
    _.isUndefined,
  ) as RunQueryTabResult;
}

export const runQueryTabParamsSchema = z.object({ tabId: tabIdSchema });

export const runQueryTabTool: McpTool = {
  name: "run_query_tab",
  title: "Run a query tab",
  description:
    "Run the SQL in an open query tab, so the user sees the results in Beekeeper Studio. Returns how the run went, not the rows. Runs only the statement types this client was approved for.",
  inputSchema: runQueryTabParamsSchema
    .safeExtend({ tabId: tabIdProp, connection: connectionProp })
    .strict(),
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    openWorldHint: false,
    title: "Run a query tab",
  },
};
