import type {
  CreateSavedQueryParams,
  SavedQueryResult,
} from "@beekeeperstudio/client";
import { z } from "zod";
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
  const title = params.title.trim();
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

export const createSavedQueryParamsSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, { error: "A saved query needs a title." })
    .describe("Title of the query."),
  text: z
    .string()
    .trim()
    .min(1, { error: "A saved query needs SQL text." })
    .describe("SQL to save."),
});
