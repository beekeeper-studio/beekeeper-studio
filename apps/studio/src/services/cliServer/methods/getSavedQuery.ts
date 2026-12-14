import type {
  SavedQueryParams,
  SavedQueryResult,
} from "@beekeeperstudio/client";
import { z } from "zod";
import type { CliRequestContext } from "../types";
import { loadSavedQuery } from "../helpers";

export async function getSavedQuery(
  params: SavedQueryParams,
  _context: CliRequestContext,
): Promise<SavedQueryResult> {
  return { savedQuery: await loadSavedQuery(Number(params.id)) };
}

export const getSavedQueryParamsSchema = z.object({
  id: z.unknown().refine(
    (id) => Number.isInteger(Number(id)) && Number(id) > 0,
    {
      error: (issue) => `"${issue.input}" is not a saved query id.`,
      params: { hint: "Run `bks saved-queries list` to see the ids." },
    },
  ).describe("Id of the saved query, from list_saved_queries."),
});
