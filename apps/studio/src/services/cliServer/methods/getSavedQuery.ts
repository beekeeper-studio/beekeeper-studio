import type { SavedQueryParams, SavedQueryResult } from "@beekeeperstudio/rpc";
import type { CliRequestContext } from "../types";
import { savedQueryId, loadSavedQuery } from "../helpers";

import {
  type McpTool,
  READ_ONLY,
  connectionProperty,
  savedQueryIdProperty,
} from "../mcp/toolShared";
import { formatSavedQuery } from "../mcp/format";

export async function getSavedQuery(
  params: SavedQueryParams,
  _context: CliRequestContext,
): Promise<SavedQueryResult> {
  const id = savedQueryId(params.id);
  return { savedQuery: await loadSavedQuery(id) };
}

export const getSavedQueryTool: McpTool = {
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
  async run(session, args, context) {
    const { value } = await session.run(
      args.connection,
      context,
      "getSavedQuery",
      { id: args.id },
    );
    return formatSavedQuery(value.savedQuery);
  },
};
