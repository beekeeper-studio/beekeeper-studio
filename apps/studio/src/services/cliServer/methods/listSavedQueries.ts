import type {
  SavedQueriesParams,
  SavedQueriesResult,
} from "@/cli/protocol";
import { z } from "zod";
import { tokenProp } from "@/cli/params";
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
