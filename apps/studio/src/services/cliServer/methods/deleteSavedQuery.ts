import {
  CliError,
  type DeleteSavedQueryResult,
  type SavedQueryParams,
} from "@/cli/protocol";
import { z } from "zod";
import { savedQueryIdProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";
import { findSavedQuery, notifySavedQueryChanged } from "../helpers";
import { getSavedQueryParamsSchema } from "./getSavedQuery";
import type { McpTool } from "@beekeeperstudio/rpc";
import { connectionProp } from "../mcp/toolShared";

export { getSavedQueryParamsSchema as deleteSavedQueryParamsSchema } from "./getSavedQuery";

export const deleteSavedQueryParamsSchema = z.object({
  token: tokenProp,
  id: savedQueryIdProp,
});

export async function deleteSavedQuery(
  params: SavedQueryParams,
  context: CliRequestContext,
): Promise<DeleteSavedQueryResult> {
  const query = await context.appdb.FavoriteQuery.findOneBy({ id: params.id });
  if (!query) {
    throw new CliError(
      "NOT_FOUND",
      `No saved query with id ${params.id}. List the saved queries to see their ids.`,
    );
  }
  await query.remove();
  context.state.rendererClient.notify("appdb/query/removed", {
    obj: { ...query, id: params.id },
  });
  return { deleted: params.id };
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
