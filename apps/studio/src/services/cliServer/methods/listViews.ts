import type { ViewsParams, ViewsResult } from "@beekeeperstudio/rpc";
import type { CliRequestContext } from "../types";

import {
  type McpTool,
  READ_ONLY,
  connectionProperty,
  schemaProperty,
} from "../mcp/toolShared";
import { toMarkdown } from "@/cli/markdown";

export async function listViews(
  params: ViewsParams,
  context: CliRequestContext,
): Promise<ViewsResult> {
  const views = await context.state.connection.listViews({
    schema: params.schema ?? null,
  });
  return {
    views: views.map((v) => ({
      schema: v.schema || undefined,
      name: v.name,
      entityType: "view" as const,
    })),
  };
}

export const listViewsTool: McpTool = {
  name: "list_views",
  title: "List views",
  description: "List the views in the database.",
  inputSchema: {
    type: "object",
    properties: { connection: connectionProperty, schema: schemaProperty },
    required: [],
    additionalProperties: false,
  },
  annotations: { ...READ_ONLY, title: "List views" },
  async run(session, args, context) {
    const { value } = await session.run(
      args.connection,
      context,
      "listViews",
      { schema: args.schema },
    );
    return toMarkdown("views", value);
  },
};
