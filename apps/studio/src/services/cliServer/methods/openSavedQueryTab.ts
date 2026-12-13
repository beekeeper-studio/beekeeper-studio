import {
  CliError,
  type OpenSavedQueryTabParams,
  type OpenTabResult,
} from "@/cli/protocol";
import { z } from "zod";
import { savedQueryIdProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";
import { findSavedQuery } from "../helpers";
import { getSavedQueryParamsSchema } from "./getSavedQuery";
import type { McpTool } from "@beekeeperstudio/rpc";
import { connectionProp } from "../mcp/toolShared";

export const openSavedQueryTabParamsSchema = z.object({
  token: tokenProp,
  id: savedQueryIdProp,
});

export async function openSavedQueryTab(
  params: OpenSavedQueryTabParams,
  context: CliRequestContext,
): Promise<OpenTabResult> {
  const query = await context.appdb.FavoriteQuery.findOneBy({ id: params.id });
  if (!query) {
    throw new CliError(
      "NOT_FOUND",
      `No saved query with id ${params.id}. List the saved queries to see their ids.`,
    );
  }
  const tabId = await context.state.rendererClient.request(
    "coreTabs/openSavedQueryTab",
    { id: query.id, title: query.title },
  );
  return { tabId };
}

export const openSavedQueryTabParamsSchema = getSavedQueryParamsSchema;

export const openSavedQueryTabTool: McpTool = {
  name: "open_saved_query_tab",
  title: "Open a saved query tab",
  description:
    "Open a saved query in a tab in Beekeeper Studio and switch to it. The SQL is not run.",
  inputSchema: openSavedQueryTabParamsSchema
    .safeExtend({ connection: connectionProp })
    .strict(),
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    openWorldHint: false,
    title: "Open a saved query tab",
  },
};
