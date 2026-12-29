import type { TableParams, IndexesResult } from "@beekeeperstudio/client";
import { z } from "zod";
import { schemaProp, tableProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";
import { findTable } from "../helpers";

export async function listTableIndexes(
  params: TableParams,
  context: CliRequestContext,
): Promise<IndexesResult> {
  const table = await findTable(params, context);
  if (table.entityType !== "table") {
    return { ...table, indexes: [] };
  }
  const indexes = await context.state.connection.listTableIndexes(
    table.name,
    table.schema,
  );
  return { ...table, indexes };
}

export const listTableIndexesParamsSchema = z.object({
  token: tokenProp,
  name: tableProp,
  schema: schemaProp.optional(),
});
