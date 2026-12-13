import type {
  SavedQueryResult,
  UpdateSavedQueryParams,
} from "@beekeeperstudio/client";
import { z } from "zod";
import type { CliRequestContext } from "../types";
import {
  findSavedQuery,
  loadSavedQuery,
  notifySavedQueryChanged,
  EXCERPT_LENGTH,
} from "../helpers";
import type { McpTool } from "@beekeeperstudio/rpc";
import {
  connectionProperty,
  savedQueryIdProperty,
} from "../mcp/toolShared";

export async function updateSavedQuery(
  params: UpdateSavedQueryParams,
  context: CliRequestContext,
): Promise<SavedQueryResult> {
  const id = Number(params.id);
  const title = params.title?.trim();
  const { state } = context;
  const query = await findSavedQuery(id);
  if (title !== undefined) {
    query.title = title;
  }
  if (params.text !== undefined) {
    query.text = params.text;
    query.excerpt = params.text.slice(0, EXCERPT_LENGTH);
  }
  await query.save();
  notifySavedQueryChanged(state, id);
  return { savedQuery: await loadSavedQuery(id) };
}

export const updateSavedQueryParamsSchema = z
  .object({
    id: savedQueryIdProperty,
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
  })
  .refine((params) => params.title !== undefined || params.text !== undefined, {
    error: "Nothing to update: pass a new title, new SQL, or both.",
  });

export const updateSavedQueryTool: McpTool = {
  name: "update_saved_query",
  title: "Update a saved query",
  description: "Change the title, the SQL, or both, of a saved query.",
  inputSchema: updateSavedQueryParamsSchema
    .safeExtend({ connection: connectionProperty })
    .strict(),
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
    title: "Update a saved query",
  },
};
