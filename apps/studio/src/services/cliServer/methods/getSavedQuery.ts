import type {
  SavedQueryParams,
  SavedQueryResult,
} from "@beekeeperstudio/client";
import { z } from "zod";
import type { CliRequestContext } from "../types";
import { loadSavedQuery } from "../helpers";
import type { McpTool } from "@beekeeperstudio/rpc";
import {
  READ_ONLY,
  connectionProperty,
  savedQueryIdProperty,
} from "../mcp/toolShared";

export async function getSavedQuery(
  params: SavedQueryParams,
  _context: CliRequestContext,
): Promise<SavedQueryResult> {
  return { savedQuery: await loadSavedQuery(Number(params.id)) };
}

export const getSavedQueryParamsSchema = z.object({
  id: savedQueryIdProperty,
});

export const getSavedQueryTool: McpTool = {
  name: "get_saved_query",
  title: "Get a saved query",
  description: "Get a saved query, its full SQL included.",
  inputSchema: getSavedQueryParamsSchema
    .safeExtend({ connection: connectionProperty })
    .strict(),
  annotations: { ...READ_ONLY, title: "Get a saved query" },
};
