import type {
  SavedQueriesParams,
  SavedQueriesResult,
} from "@beekeeperstudio/client";
import { FavoriteQuery } from "@/common/appdb/models/favorite_query";
import type { CliRequestContext } from "../types";

export async function listSavedQueries(
  _params: SavedQueriesParams,
  _context: CliRequestContext,
): Promise<SavedQueriesResult> {
  const queries = await FavoriteQuery.find({ order: { title: "ASC" } });
  return { savedQueries: queries.map((query) => query.toSummary()) };
}
