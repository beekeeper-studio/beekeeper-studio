import type { SavedQueryParams, SavedQueryResult } from "@beekeeperstudio/rpc";
import type { CliRequestContext } from "../types";
import { savedQueryId, loadSavedQuery } from "../helpers";

import { z } from "zod";
import {
  type McpTool,
  READ_ONLY,
  connectionProperty,
  savedQueryIdProperty,
} from "../mcp/toolShared";

export async function getSavedQuery(
  params: SavedQueryParams,
  _context: CliRequestContext,
): Promise<SavedQueryResult> {
  const id = savedQueryId(params.id);
  return { savedQuery: await loadSavedQuery(id) };
}

export const getSavedQueryTool: McpTool = {
  method: "getSavedQuery",
  name: "get_saved_query",
  title: "Get a saved query",
  description: "Get a saved query, its full SQL included.",
  inputSchema: z.strictObject({
    connection: connectionProperty,
    id: savedQueryIdProperty,
  }),
  annotations: { ...READ_ONLY, title: "Get a saved query" },
};
