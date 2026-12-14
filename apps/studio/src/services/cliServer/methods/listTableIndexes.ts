import type { TableParams, IndexesResult } from "@beekeeperstudio/client";
import { z } from "zod";
import type { CliRequestContext } from "../types";
import { findTable } from "../helpers";

export async function listTableIndexes(
  params: TableParams,
  context: CliRequestContext,
): Promise<IndexesResult> {
  const { state } = context;
  const table = await findTable(params, context);
  if (table.entityType !== "table") {
    return { ...table, indexes: [] };
  }
  const indexes = await state.connection.listTableIndexes(
    table.name,
    table.schema,
  );
  return { ...table, indexes };
}

export const listTableIndexesParamsSchema = z.object({
  name: z
    .string()
    .min(1, { error: "A table or view name is needed." })
    .describe("Table or view name."),
});
