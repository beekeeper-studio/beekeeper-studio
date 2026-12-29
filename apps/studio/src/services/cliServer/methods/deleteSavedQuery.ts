import {
  CliError,
  type DeleteSavedQueryResult,
  type SavedQueryParams,
} from "@/cli/protocol";
import type { McpTool } from "@/lib/rpc";
import { z } from "zod";
import { connectionProp, savedQueryIdProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";

export const deleteSavedQueryParamsSchema = z.object({
  token: tokenProp,
  id: savedQueryIdProp,
});

export const deleteSavedQueryTool: McpTool = {
  name: "delete_saved_query",
  title: "Delete a saved query",
  description: "Delete a query saved in Beekeeper Studio.",
  inputSchema: deleteSavedQueryParamsSchema
    .omit({ token: true })
    .safeExtend({ connection: connectionProp.optional() }),
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
    title: "Delete a saved query",
  },
};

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
