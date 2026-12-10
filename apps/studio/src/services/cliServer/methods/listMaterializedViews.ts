import type {
  MaterializedViewsParams,
  MaterializedViewsResult,
} from "@beekeeperstudio/rpc";
import type { CliRequestContext } from "../types";

import {
  type McpTool,
  READ_ONLY,
  connectionProperty,
  schemaProperty,
} from "../mcp/toolShared";
import { toMarkdown } from "@/cli/markdown";

export async function listMaterializedViews(
  params: MaterializedViewsParams,
  context: CliRequestContext,
): Promise<MaterializedViewsResult> {
  const views = await context.state.connection.listMaterializedViews({
    schema: params.schema ?? null,
  });
  return {
    materializedViews: views.map((v) => ({
      schema: v.schema || undefined,
      name: v.name,
      entityType: "materialized-view" as const,
    })),
  };
}

export const listMaterializedViewsTool: McpTool = {
  name: "list_materialized_views",
  title: "List materialized views",
  description: "List the materialized views in the database.",
  inputSchema: {
    type: "object",
    properties: { connection: connectionProperty, schema: schemaProperty },
    required: [],
    additionalProperties: false,
  },
  annotations: { ...READ_ONLY, title: "List materialized views" },
  async run(session, args, context) {
    const { value } = await session.run(
      args.connection,
      context,
      "listMaterializedViews",
      { schema: args.schema },
    );
    return toMarkdown("materializedViews", value);
  },
};
