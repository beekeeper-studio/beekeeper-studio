import type {
  MaterializedViewsParams,
  MaterializedViewsResult,
} from "@/cli/protocol";
import { z } from "zod";
import { schemaProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";
import { z } from "zod";
import type { McpTool } from "@beekeeperstudio/rpc";
import {
  READ_ONLY,
  connectionProperty,
  schemaProperty,
} from "../mcp/toolShared";

export const listMaterializedViewsParamsSchema = z.object({
  token: tokenProp,
  schema: schemaProp.optional(),
});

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
  inputSchema: z.strictObject({
    connection: connectionProperty,
    schema: schemaProperty,
  }),
  annotations: { ...READ_ONLY, title: "List materialized views" },
};
