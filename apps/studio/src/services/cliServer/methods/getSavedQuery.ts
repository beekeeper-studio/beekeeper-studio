import type {
  SavedQueryParams,
  SavedQueryResult,
} from "@beekeeperstudio/client";
import { z } from "zod";
import type { CliRequestContext } from "../types";
import { loadSavedQuery } from "../helpers";
import type { McpTool } from "@beekeeperstudio/rpc";
import { connectionProp, savedQueryIdProp } from "../mcpHelpers";

export async function getSavedQuery(
  params: SavedQueryParams,
  _context: CliRequestContext,
): Promise<SavedQueryResult> {
  return { savedQuery: await loadSavedQuery(Number(params.id)) };
}

export const getSavedQueryParamsSchema = z.object({
  id: savedQueryIdProp,
});

export const getSavedQueryTool: McpTool = {
  name: "get_saved_query",
  title: "Get a saved query",
  description: "Get a saved query, its full SQL included.",
  inputSchema: getSavedQueryParamsSchema
    .safeExtend({ connection: connectionProp })
    .strict(),
  annotations: {
    readOnlyHint: true,
    openWorldHint: false,
    title: "Get a saved query",
  },
};
