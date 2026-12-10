import type { SavedQueryParams, SavedQueryResult } from "@beekeeperstudio/rpc";
import type { CliRequestContext } from "../types";
import { savedQueryId, loadSavedQuery } from "../helpers";

export async function getSavedQuery(
  params: SavedQueryParams,
  _context: CliRequestContext,
): Promise<SavedQueryResult> {
  const id = savedQueryId(params.id);
  return { savedQuery: await loadSavedQuery(id) };
}
