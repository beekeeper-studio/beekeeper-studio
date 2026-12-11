import type { SavedQueryParams, SavedQueryResult } from "@beekeeperstudio/rpc";
import type { CliRequestContext } from "../types";
import { savedQueryId, loadSavedQuery } from "../helpers";

import {
  simpleMcpTool,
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

export const getSavedQueryTool = simpleMcpTool({
  name: "get_saved_query",
  title: "Get a saved query",
  description: "Get a saved query, its full SQL included.",
  inputSchema: {
    type: "object",
    properties: { connection: connectionProperty, id: savedQueryIdProperty },
    required: ["id"],
    additionalProperties: false,
  },
  annotations: { ...READ_ONLY, title: "Get a saved query" },
  handle: getSavedQuery,
});
