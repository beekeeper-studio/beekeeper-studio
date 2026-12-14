import type {
  DeleteSavedQueryResult,
  SavedQueryParams,
} from "@beekeeperstudio/client";
import type { CliRequestContext } from "../types";
import { findSavedQuery, notifySavedQueryChanged } from "../helpers";

export { getSavedQueryParamsSchema as deleteSavedQueryParamsSchema } from "./getSavedQuery";

export async function deleteSavedQuery(
  params: SavedQueryParams,
  context: CliRequestContext,
): Promise<DeleteSavedQueryResult> {
  const id = Number(params.id);
  const query = await findSavedQuery(id);
  await query.remove();
  notifySavedQueryChanged(context.state, id);
  return { deleted: id };
}
