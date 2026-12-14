import type {
  SavedQueriesParams,
  SavedQueriesResult,
} from "@/cli/protocol";
import { z } from "zod";
import { tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";
import { z } from "zod";
import type { McpTool } from "@beekeeperstudio/rpc";
import { connectionProp } from "../mcpHelpers";

export const listSavedQueriesParamsSchema = z.object({ token: tokenProp });

export async function listSavedQueries(
  _params: SavedQueriesParams,
  context: CliRequestContext,
): Promise<SavedQueriesResult> {
  const queries = await context.appdb.FavoriteQuery.find({
    order: { title: "ASC" },
  });
  return { savedQueries: queries.map((query) => query.toSummary()) };
}

export const listSavedQueriesTool: McpTool = {
  name: "list_saved_queries",
  title: "List saved queries",
  description:
    "List the queries saved in Beekeeper Studio, with the start of each one's SQL.",
  inputSchema: z.strictObject({
    connection: connectionProp,
  }),
  annotations: {
    readOnlyHint: true,
    openWorldHint: false,
    title: "List saved queries",
  },
};
