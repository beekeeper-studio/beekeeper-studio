import {
  CliError,
  type SavedQueryResult,
  type UpdateSavedQueryParams,
} from "@/cli/protocol";
import type { McpTool } from "@/lib/rpc";
import { z } from "zod";
import { connectionProp, savedQueryIdProp, tokenProp } from "@/cli/params";
import globals from "@/common/globals";
import type { CliRequestContext } from "../types";

// Refinements block .omit(), so the tool is built from the fields alone.
const updateSavedQueryFieldsSchema = z.object({
  token: tokenProp,
  id: savedQueryIdProp,
  title: z
    .string()
    .trim()
    .min(1, { error: "A saved query title cannot be empty." })
    .describe("New title.")
    .optional(),
  text: z
    .string()
    .trim()
    .min(1, { error: "A saved query cannot be emptied." })
    .describe("New SQL.")
    .optional(),
});

export const updateSavedQueryParamsSchema = updateSavedQueryFieldsSchema.refine(
  (params) => params.title !== undefined || params.text !== undefined,
  { error: "Nothing to update: pass a new title, new SQL, or both." },
);

export const updateSavedQueryTool: McpTool = {
  name: "update_saved_query",
  title: "Update a saved query",
  description: "Change the title, the SQL, or both, of a saved query.",
  inputSchema: updateSavedQueryFieldsSchema
    .omit({ token: true })
    .safeExtend({ connection: connectionProp.optional() }),
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
    title: "Update a saved query",
  },
};

export async function updateSavedQuery(
  params: UpdateSavedQueryParams,
  context: CliRequestContext,
): Promise<SavedQueryResult> {
  // text is not selected by default.
  const query = await context.appdb.FavoriteQuery.createQueryBuilder("q")
    .addSelect("q.text")
    .where("q.id = :id", { id: params.id })
    .getOne();
  if (!query) {
    throw new CliError(
      "NOT_FOUND",
      `No saved query with id ${params.id}. List the saved queries to see their ids.`,
    );
  }

  if (params.title !== undefined) {
    query.title = params.title;
  }
  if (params.text !== undefined) {
    query.text = params.text;
    query.excerpt = params.text.slice(0, globals.queryExcerptLength);
  }
  await query.save();
  context.state.rendererClient.notify("appdb/query/saved", { obj: query });

  return { savedQuery: { ...query.toSummary(), text: query.text } };
}
