import {
  CliError,
  type SavedQueryResult,
  type UpdateSavedQueryParams,
} from "@beekeeperstudio/rpc";
import type { CliRequestContext } from "../types";
import {
  savedQueryId,
  findSavedQuery,
  loadSavedQuery,
  notifySavedQueryChanged,
  EXCERPT_LENGTH,
} from "../helpers";

import {
  simpleMcpTool,
  connectionProperty,
  savedQueryIdProperty,
  sqlProperty,
} from "../mcp/toolShared";

export async function updateSavedQuery(
  params: UpdateSavedQueryParams,
  context: CliRequestContext,
): Promise<SavedQueryResult> {
  const id = savedQueryId(params.id);
  const title = params.title?.trim();
  if (params.title !== undefined && !title) {
    throw new CliError("USAGE", "A saved query title cannot be empty.");
  }
  if (params.text !== undefined && !params.text.trim()) {
    throw new CliError("USAGE", "A saved query cannot be emptied.");
  }
  if (title === undefined && params.text === undefined) {
    throw new CliError(
      "USAGE",
      "Nothing to update: pass a new title, new SQL, or both.",
    );
  }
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

export const updateSavedQueryTool = simpleMcpTool({
  name: "update_saved_query",
  title: "Update a saved query",
  description: "Change the title, the SQL, or both, of a saved query.",
  inputSchema: {
    type: "object",
    properties: {
      connection: connectionProperty,
      id: savedQueryIdProperty,
      title: { type: "string", minLength: 1, description: "New title." },
      sql: { ...sqlProperty, description: "New SQL." },
    },
    required: ["id"],
    additionalProperties: false,
  },
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
    title: "Update a saved query",
  },
  handle: (args, context) =>
    updateSavedQuery({ ...args, text: args.sql }, context),
});
