import type {
  Column,
  TableParams,
  ColumnsResult,
} from "@beekeeperstudio/client";
import { z } from "zod";
import _ from "lodash";
import type { ExtendedTableColumn } from "@/lib/db/models";
import type { CliRequestContext } from "../types";
import { findTable } from "../helpers";
import type { McpTool } from "@beekeeperstudio/rpc";
import { connectionProp } from "../mcpHelpers";

export async function listTableColumns(
  params: TableParams,
  context: CliRequestContext,
): Promise<ColumnsResult> {
  const { state } = context;
  const table = await findTable(params, context);
  const columns = await (table.entityType === "materialized-view"
    ? state.connection.listMaterializedViewColumns(table.name, table.schema)
    : state.connection.listTableColumns(table.name, table.schema));
  const mapped = columns.map((column) => {
    const extended = column as Partial<ExtendedTableColumn>;
    return _.omitBy(
      {
        name: column.columnName,
        dataType: column.dataType,
        nullable: extended.nullable,
        defaultValue: extended.defaultValue,
        primaryKey: extended.primaryKey,
        comment: extended.comment,
        ordinalPosition: extended.ordinalPosition,
        generated: extended.generated,
        array: extended.array,
        enumValues: extended.enumValues,
      },
      _.isUndefined,
    ) as Column;
  });
  return { ...table, columns: mapped };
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
