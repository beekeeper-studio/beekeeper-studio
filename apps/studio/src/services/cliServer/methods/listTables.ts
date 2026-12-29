import type { TablesParams, TablesResult } from "@beekeeperstudio/client";
import { z } from "zod";
import { schemaProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";

export async function listTables(
  params: TablesParams,
  context: CliRequestContext,
): Promise<TablesResult> {
  const tables = await context.state.connection.listTables({
    schema: params.schema ?? null,
  });
  return {
    tables: tables.map((t) => ({
      schema: t.schema || undefined,
      name: t.name,
      entityType: "table" as const,
    })),
  };
}

export const listTablesParamsSchema = z.object({
  token: tokenProp,
  schema: schemaProp.optional(),
});
