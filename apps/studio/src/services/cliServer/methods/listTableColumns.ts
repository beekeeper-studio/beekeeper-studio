import type { Column, TableParams, ColumnsResult } from "@beekeeperstudio/rpc";
import _ from "lodash";
import type { ExtendedTableColumn } from "@/lib/db/models";
import type { CliRequestContext } from "../types";
import { findTable } from "../helpers";

import {
  type McpTool,
  READ_ONLY,
  tableProperties,
  tableTarget,
} from "../mcp/toolShared";
import { toMarkdown } from "@/cli/markdown";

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

export const listTableColumnsTool: McpTool = {
  name: "list_table_columns",
  title: "List table columns",
  description: "List the columns of a table or view, with their types.",
  inputSchema: {
    type: "object",
    properties: tableProperties,
    required: ["name"],
    additionalProperties: false,
  },
  annotations: { ...READ_ONLY, title: "List table columns" },
  async run(session, args, context) {
    const { value } = await session.run(
      args.connection,
      context,
      "listTableColumns",
      tableTarget(args),
    );
    return toMarkdown("columns", value);
  },
};
