import { CliError, type ColumnsResult, type TableParams } from "@/cli/protocol";
import { z } from "zod";
import type { ExtendedTableColumn } from "@/lib/db/models";
import { schemaProp, tableProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";
import { findTable } from "../helpers";
import type { McpTool } from "@beekeeperstudio/rpc";
import { connectionProp } from "../mcpHelpers";

export const listTableColumnsParamsSchema = z.object({
  token: tokenProp,
  name: tableProp,
  schema: schemaProp.optional(),
});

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

export const listTableColumnsParamsSchema = z.object({
  name: z
    .string()
    .min(1, { error: "A table or view name is needed." })
    .describe("Table or view name."),
  schema: z.string().describe("Schema of the table or view.").optional(),
});

export const listTableColumnsTool: McpTool = {
  name: "list_table_columns",
  title: "List table columns",
  description: "List the columns of a table or view, with their types.",
  inputSchema: listTableColumnsParamsSchema
    .safeExtend({ connection: connectionProp })
    .strict(),
  annotations: {
    readOnlyHint: true,
    openWorldHint: false,
    title: "List table columns",
  },
};
