import type {
  DeleteSavedQueryResult,
  SavedQueryParams,
} from "@beekeeperstudio/client";
import { z } from "zod";
import { savedQueryIdProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";
import { findSavedQuery } from "../helpers";

export async function deleteSavedQuery(
  params: SavedQueryParams,
  context: CliRequestContext,
): Promise<DeleteSavedQueryResult> {
  const query = await findSavedQuery(params.id);
  await query.remove();
  // remove() clears the id.
  context.state.rendererClient.notify("appdb/query/removed", {
    obj: { ...query, id: params.id },
  });
  return { deleted: params.id };
}

export const deleteSavedQueryParamsSchema = z.object({
  token: tokenProp,
  id: savedQueryIdProp,
});
