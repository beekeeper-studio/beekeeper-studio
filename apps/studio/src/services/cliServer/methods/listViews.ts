import type { ViewsParams, ViewsResult } from "@beekeeperstudio/client";
import { z } from "zod";
import { schemaProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";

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
