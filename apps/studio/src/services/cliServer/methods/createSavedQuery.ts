import type {
  CreateSavedQueryParams,
  SavedQueryResult,
} from "@/cli/protocol";
import { z } from "zod";
import { FavoriteQuery } from "@/common/appdb/models/favorite_query";
import globals from "@/common/globals";
import { tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";
import { loadSavedQuery } from "../helpers";

export async function createSavedQuery(
  params: CreateSavedQueryParams,
  context: CliRequestContext,
): Promise<SavedQueryResult> {
  const query = new FavoriteQuery().withProps({
    title: params.title,
    text: params.text,
    excerpt: params.text.slice(0, globals.queryExcerptLength),
    database: context.state.database,
  });
  await query.save();
  context.state.rendererClient.notify("appdb/query/saved", { obj: query });
  return { savedQuery: await loadSavedQuery(query.id) };
}

export const createSavedQueryParamsSchema = z.object({
  token: tokenProp,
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
