import type {
  Column,
  TableParams,
  ColumnsResult,
} from "@beekeeperstudio/client";
import { z } from "zod";
import _ from "lodash";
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
  token: tokenProp,
  name: tableProp,
  schema: schemaProp.optional(),
});
