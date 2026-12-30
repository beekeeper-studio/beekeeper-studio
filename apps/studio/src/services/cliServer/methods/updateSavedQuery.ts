import type {
  SavedQueryResult,
  UpdateSavedQueryParams,
} from "@/cli/protocol";
import { z } from "zod";
import { savedQueryIdProp, tokenProp } from "@/cli/params";
import globals from "@/common/globals";
import type { CliRequestContext } from "../types";
import { findSavedQuery, loadSavedQuery } from "../helpers";

export async function updateSavedQuery(
  params: UpdateSavedQueryParams,
  context: CliRequestContext,
): Promise<SavedQueryResult> {
  const query = await findSavedQuery(params.id);
  if (params.title !== undefined) {
    query.title = params.title;
  }
  if (params.text !== undefined) {
    query.text = params.text;
    query.excerpt = params.text.slice(0, globals.queryExcerptLength);
  }
  await query.save();
  context.state.rendererClient.notify("appdb/query/saved", { obj: query });
  return { savedQuery: await loadSavedQuery(params.id) };
}

export const updateSavedQueryParamsSchema = z
  .object({
    token: tokenProp,
    id: savedQueryIdProp,
    title: z
      .string()
      .trim()
      .min(1, { error: "A saved query title cannot be empty." })
      .describe("New title.")
      .optional(),
    text: z
      .string()
      .trim()
      .min(1, { error: "A saved query cannot be emptied." })
      .describe("New SQL.")
      .optional(),
  })
  .refine((params) => params.title !== undefined || params.text !== undefined, {
    error: "Nothing to update: pass a new title, new SQL, or both.",
  });
