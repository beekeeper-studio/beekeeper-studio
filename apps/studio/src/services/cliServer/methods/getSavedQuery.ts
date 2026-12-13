import {
  CliError,
  type SavedQueryParams,
  type SavedQueryResult,
} from "@/cli/protocol";
import { z } from "zod";
import { savedQueryIdProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";
import { loadSavedQuery } from "../helpers";
import type { McpTool } from "@beekeeperstudio/rpc";
import {
  READ_ONLY,
  connectionProperty,
  savedQueryIdProperty,
} from "../mcp/toolShared";

export const getSavedQueryParamsSchema = z.object({
  token: tokenProp,
  id: savedQueryIdProp,
});

export async function getSavedQuery(
  params: SavedQueryParams,
  context: CliRequestContext,
): Promise<SavedQueryResult> {
  // text is not selected by default.
  const query = await context.appdb.FavoriteQuery.createQueryBuilder("q")
    .addSelect("q.text")
    .where("q.id = :id", { id: params.id })
    .getOne();
  if (!query) {
    throw new CliError(
      "NOT_FOUND",
      `No saved query with id ${params.id}. List the saved queries to see their ids.`,
    );
  }
  return { savedQuery: { ...query.toSummary(), text: query.text } };
}

export const getSavedQueryParamsSchema = z.object({
  id: savedQueryIdProperty,
});

export const getSavedQueryTool: McpTool = {
  name: "get_saved_query",
  title: "Get a saved query",
  description: "Get a saved query, its full SQL included.",
  inputSchema: getSavedQueryParamsSchema
    .safeExtend({ connection: connectionProperty })
    .strict(),
  annotations: { ...READ_ONLY, title: "Get a saved query" },
};
