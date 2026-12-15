import type {
  SavedQueriesParams,
  SavedQueriesResult,
} from "@beekeeperstudio/client";
import type { McpTool } from "@beekeeperstudio/rpc";
import { z } from "zod";
import { connectionProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";

export const listSavedQueriesParamsSchema = z.object({ token: tokenProp });

export async function listSavedQueries(
  _params: SavedQueriesParams,
  context: CliRequestContext,
): Promise<SavedQueriesResult> {
  const queries = await context.appdb.FavoriteQuery.find({
    order: { title: "ASC" },
  });
  return { savedQueries: queries.map((query) => query.toSummary()) };
}

export const listSavedQueriesParamsSchema = z.object({ token: tokenProp });

export const listSavedQueriesTool: McpTool = {
  name: "list_saved_queries",
  title: "List saved queries",
  description:
    "List the queries saved in Beekeeper Studio, with the start of each one's SQL.",
  inputSchema: listSavedQueriesParamsSchema
    .omit({ token: true })
    .safeExtend({ connection: connectionProp.optional() }),
  annotations: {
    readOnlyHint: true,
    openWorldHint: false,
    title: "List saved queries",
  },
};
