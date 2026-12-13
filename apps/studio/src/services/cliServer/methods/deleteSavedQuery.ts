import type {
  DeleteSavedQueryResult,
  SavedQueryParams,
} from "@beekeeperstudio/client";
import type { CliRequestContext } from "../types";
import { findSavedQuery, notifySavedQueryChanged } from "../helpers";
import { getSavedQueryParamsSchema } from "./getSavedQuery";
import type { McpTool } from "@beekeeperstudio/rpc";
import { connectionProp } from "../mcp/toolShared";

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

export const deleteSavedQueryTool: McpTool = {
  name: "delete_saved_query",
  title: "Delete a saved query",
  description: "Delete a query saved in Beekeeper Studio.",
  inputSchema: getSavedQueryParamsSchema
    .safeExtend({ connection: connectionProp })
    .strict(),
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
    title: "Delete a saved query",
  },
};
