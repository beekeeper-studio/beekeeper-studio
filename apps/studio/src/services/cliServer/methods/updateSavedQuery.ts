import type {
  SavedQueryResult,
  UpdateSavedQueryParams,
} from "@beekeeperstudio/client";
import { z } from "zod";
import type { CliRequestContext } from "../types";
import {
  findSavedQuery,
  loadSavedQuery,
  notifySavedQueryChanged,
  EXCERPT_LENGTH,
} from "../helpers";

export async function updateSavedQuery(
  params: UpdateSavedQueryParams,
  context: CliRequestContext,
): Promise<SavedQueryResult> {
  const id = Number(params.id);
  const title = params.title?.trim();
  const { state } = context;
  const query = await findSavedQuery(id);
  if (title !== undefined) {
    query.title = title;
  }
  if (params.text !== undefined) {
    query.text = params.text;
    query.excerpt = params.text.slice(0, EXCERPT_LENGTH);
  }
  await query.save();
  notifySavedQueryChanged(state, id);
  return { savedQuery: await loadSavedQuery(id) };
}

export const updateSavedQueryParamsSchema = z
  .object({
    id: z.unknown().refine(
      (id) => Number.isInteger(Number(id)) && Number(id) > 0,
      {
        error: (issue) => `"${issue.input}" is not a saved query id.`,
        params: { hint: "Run `bks saved-queries list` to see the ids." },
      },
    ).describe("Id of the saved query, from list_saved_queries."),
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
