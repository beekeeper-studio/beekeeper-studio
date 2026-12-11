import type { ViewsParams, ViewsResult } from "@beekeeperstudio/rpc";
import type { CliRequestContext } from "../types";

import {
  simpleMcpTool,
  READ_ONLY,
  connectionProperty,
  schemaProperty,
} from "../mcp/toolShared";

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

export const listViewsTool = simpleMcpTool({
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
  handle: listViews,
});
