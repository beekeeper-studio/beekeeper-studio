import type {
  MaterializedViewsParams,
  MaterializedViewsResult,
} from "@beekeeperstudio/client";
import { z } from "zod";
import { schemaProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";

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

export const listMaterializedViewsParamsSchema = z.object({
  token: tokenProp,
  schema: schemaProp.optional(),
});
