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
  type McpTool,
  connectionProperty,
  savedQueryIdProperty,
  sqlProperty,
} from "../mcp/toolShared";
import { mcpError } from "../mcp/errors";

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

export const updateSavedQueryTool: McpTool = {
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
  async run(session, args, context) {
    if (args.title === undefined && args.sql === undefined) {
      throw mcpError("USAGE", "Pass a new `title`, new `sql`, or both.");
    }
    await session.run(args.connection, context, "updateSavedQuery", {
      id: args.id,
      title: args.title,
      text: args.sql,
    });
    return `Saved query ${args.id} was updated.`;
  },
};
