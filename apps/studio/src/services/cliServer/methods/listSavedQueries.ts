import type {
  SavedQueriesParams,
  SavedQueriesResult,
} from "@beekeeperstudio/client";
import { FavoriteQuery } from "@/common/appdb/models/favorite_query";
import type { CliRequestContext } from "../types";
import { z } from "zod";
import type { McpTool } from "@beekeeperstudio/rpc";
import {
  READ_ONLY,
  connectionProperty,
} from "../mcp/toolShared";

export async function listSavedQueries(
  _params: SavedQueriesParams,
  _context: CliRequestContext,
): Promise<SavedQueriesResult> {
  const queries = await FavoriteQuery.find({ order: { title: "ASC" } });
  return { savedQueries: queries.map((query) => query.toSummary()) };
}

export const listSavedQueriesTool: McpTool = {
  name: "list_saved_queries",
  title: "List saved queries",
  description:
    "List the queries saved in Beekeeper Studio, with the start of each one's SQL.",
  inputSchema: z.strictObject({
    connection: connectionProperty,
  }),
  annotations: { ...READ_ONLY, title: "List saved queries" },
};
