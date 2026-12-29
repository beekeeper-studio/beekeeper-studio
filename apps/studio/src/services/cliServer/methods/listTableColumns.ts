import {
  CliError,
  type ColumnsResult,
  type TableParams,
} from "@/cli/protocol";
import type { ExtendedTableColumn } from "@/lib/db/models";
import type { McpTool } from "@/lib/rpc";
import { z } from "zod";
import { connectionProp, schemaProp, tableProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";

export const listTableColumnsParamsSchema = z.object({
  token: tokenProp,
  name: tableProp,
  schema: schemaProp.optional(),
});

export const listTableColumnsTool: McpTool = {
  name: "list_table_columns",
  title: "List table columns",
  description: "List the columns of a table or view, with their types.",
  inputSchema: listTableColumnsParamsSchema
    .omit({ token: true })
    .safeExtend({ connection: connectionProp.optional() }),
  annotations: {
    readOnlyHint: true,
    openWorldHint: false,
    title: "List table columns",
  },
};

export async function listTableColumns(
  params: TableParams,
  context: CliRequestContext,
): Promise<ColumnsResult> {
  const schema = params.schema ?? context.state.defaultSchema;
  let columns = await context.state.connection.listTableColumns(
    params.name,
    schema,
  );
  if (columns.length === 0) {
    // Postgres leaves materialized views out of listTableColumns.
    columns = (await context.state.connection.listMaterializedViewColumns(
      params.name,
      schema,
    )) as ExtendedTableColumn[];
  }
  if (columns.length === 0) {
    throw new CliError(
      "NOT_FOUND",
      `No table or view named "${params.name}"${schema ? ` in schema "${schema}"` : ""}. ` +
        "List the tables or views to see the available names.",
    );
  }
  return { columns };
}
