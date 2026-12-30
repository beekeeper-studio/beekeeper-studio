import type { TableParams, ColumnsResult } from "@/cli/protocol";
import { z } from "zod";
import type { ExtendedTableColumn } from "@/lib/db/models";
import { schemaProp, tableProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";
import { findTable } from "../helpers";

export async function listTableColumns(
  params: TableParams,
  context: CliRequestContext,
): Promise<ColumnsResult> {
  const table = await findTable(params, context);
  const columns = await (table.entityType === "materialized-view"
    ? context.state.connection.listMaterializedViewColumns(
        table.name,
        table.schema,
      )
    : context.state.connection.listTableColumns(table.name, table.schema));
  return { ...table, columns: columns as ExtendedTableColumn[] };
}

export const listTableColumnsParamsSchema = z.object({
  token: tokenProp,
  name: tableProp,
  schema: schemaProp.optional(),
});
