import type { ViewsParams, ViewsResult } from "@/cli/protocol";
import { z } from "zod";
import { schemaProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";
import { z } from "zod";
import type { McpTool } from "@beekeeperstudio/rpc";
import { connectionProp, schemaProp } from "../mcpHelpers";

export const listViewsParamsSchema = z.object({
  token: tokenProp,
  schema: schemaProp.optional(),
});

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
  inputSchema: z.strictObject({
    connection: connectionProp,
    schema: schemaProp,
  }),
  annotations: {
    readOnlyHint: true,
    openWorldHint: false,
    title: "List views",
  },
};
