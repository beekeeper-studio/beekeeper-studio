import type {
  SavedQueriesParams,
  SavedQueriesResult,
} from "@beekeeperstudio/rpc";
import { FavoriteQuery } from "@/common/appdb/models/favorite_query";
import type { CliRequestContext } from "../types";

import { type McpTool, READ_ONLY, connectionProperty } from "../mcp/toolShared";
import { toMarkdown } from "@/cli/markdown";

export async function listSavedQueries(
  _params: SavedQueriesParams,
  _context: CliRequestContext,
): Promise<SavedQueriesResult> {
  const queries = await FavoriteQuery.find({ order: { title: "ASC" } });
  return { savedQueries: queries.map((query) => query.toSummary()) };
}

export const listSavedQueriesTool: McpTool = {
  name: "list_saved_queries",
  title: "List saved queries",
  description:
    "List the queries saved in Beekeeper Studio, with the start of each one's SQL.",
  inputSchema: {
    type: "object",
    properties: { connection: connectionProperty },
    required: [],
    additionalProperties: false,
  },
  annotations: { ...READ_ONLY, title: "List saved queries" },
  async run(session, args, context) {
    const { value } = await session.run(
      args.connection,
      context,
      "listSavedQueries",
      {},
    );
    return toMarkdown("savedQueries", value);
  },
};
