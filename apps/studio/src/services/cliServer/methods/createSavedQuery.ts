import type {
  CreateSavedQueryParams,
  SavedQueryResult,
} from "@/cli/protocol";
import { z } from "zod";
import { tokenProp } from "@/cli/params";
import globals from "@/common/globals";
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

export const createSavedQueryParamsSchema = z.object({
  token: tokenProp,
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

export async function createSavedQuery(
  params: CreateSavedQueryParams,
  context: CliRequestContext,
): Promise<SavedQueryResult> {
  const query = new context.appdb.FavoriteQuery().withProps({
    title: params.title,
    text: params.text,
    excerpt: params.text.slice(0, globals.queryExcerptLength),
    database: context.state.database,
  });
  await query.save();
  context.state.rendererClient.notify("appdb/query/saved", { obj: query });
  return { savedQuery: { ...query.toSummary(), text: query.text } };
}

export const createSavedQueryParamsSchema = z.object({
  token: tokenProp,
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
