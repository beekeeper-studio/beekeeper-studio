import type {
  SavedQueryParams,
  SavedQueryResult,
} from "@/cli/protocol";
import { z } from "zod";
import { savedQueryIdProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";
import { loadSavedQuery } from "../helpers";

export const getSavedQueryParamsSchema = z.object({
  token: tokenProp,
  id: savedQueryIdProp,
});

export async function getSavedQuery(
  params: SavedQueryParams,
  _context: CliRequestContext,
): Promise<SavedQueryResult> {
  return { savedQuery: await loadSavedQuery(params.id) };
}
