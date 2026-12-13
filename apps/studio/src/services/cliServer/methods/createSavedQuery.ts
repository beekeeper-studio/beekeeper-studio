import type {
  CreateSavedQueryParams,
  SavedQueryResult,
} from "@beekeeperstudio/client";
import { z } from "zod";
import { FavoriteQuery } from "@/common/appdb/models/favorite_query";
import type { CliRequestContext } from "../types";
import {
  loadSavedQuery,
  notifySavedQueryChanged,
  EXCERPT_LENGTH,
} from "../helpers";
import type { McpTool } from "@beekeeperstudio/rpc";
import {
  connectionProperty,
} from "../mcp/toolShared";

export async function createSavedQuery(
  params: CreateSavedQueryParams,
  context: CliRequestContext,
): Promise<SavedQueryResult> {
  const title = params.title.trim();
  const { state } = context;
  const query = new FavoriteQuery().withProps({
    title,
    text: params.text,
    excerpt: params.text.slice(0, EXCERPT_LENGTH),
    database: state.database,
  });
  await query.save();
  notifySavedQueryChanged(state, query.id);
  return { savedQuery: await loadSavedQuery(query.id) };
}

export const createSavedQueryParamsSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, { error: "A saved query needs a title." })
    .describe("Title of the query."),
  text: z
    .string()
    .trim()
    .min(1, { error: "A saved query needs SQL text." })
    .describe("SQL to save."),
});

export const createSavedQueryTool: McpTool = {
  name: "create_saved_query",
  title: "Save a query",
  description: "Save a new query in Beekeeper Studio.",
  inputSchema: createSavedQueryParamsSchema
    .safeExtend({ connection: connectionProperty })
    .strict(),
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
    title: "Save a query",
  },
};
