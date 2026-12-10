import {
  CliError,
  type CreateSavedQueryParams,
  type SavedQueryResult,
} from "@beekeeperstudio/rpc";
import { FavoriteQuery } from "@/common/appdb/models/favorite_query";
import type { CliRequestContext } from "../types";
import {
  loadSavedQuery,
  notifySavedQueryChanged,
  EXCERPT_LENGTH,
} from "../helpers";

export async function createSavedQuery(
  params: CreateSavedQueryParams,
  context: CliRequestContext,
): Promise<SavedQueryResult> {
  const title = params.title?.trim();
  if (!title) {
    throw new CliError("USAGE", "A saved query needs a title.");
  }
  if (!params.text?.trim()) {
    throw new CliError("USAGE", "A saved query needs SQL text.");
  }
  const { state } = context;
  const query = new FavoriteQuery().withProps({
    title,
    text: params.text,
    excerpt: params.text.slice(0, EXCERPT_LENGTH),
    database: state.database,
  });
  await query.save();
  notifySavedQueryChanged(state, query.id);
  return { savedQuery: await loadSavedQuery(query.id) };
}
