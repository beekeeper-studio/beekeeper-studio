import type { ViewsParams, ViewsResult } from "@beekeeperstudio/client";
import type { McpTool } from "@beekeeperstudio/rpc";
import { z } from "zod";
import { connectionProp, tokenProp, schemaProp } from "@/cli/params";
import type { CliRequestContext } from "../types";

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

export const listViewsParamsSchema = z.object({
  token: tokenProp,
  schema: schemaProp.optional(),
});

export const listViewsTool: McpTool = {
  name: "list_views",
  title: "List views",
  description: "List the views in the database.",
  inputSchema: listViewsParamsSchema
    .omit({ token: true })
    .safeExtend({ connection: connectionProp.optional() }),
  annotations: {
    readOnlyHint: true,
    openWorldHint: false,
    title: "List views",
  },
};
