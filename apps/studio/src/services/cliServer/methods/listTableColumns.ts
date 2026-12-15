import {
  CliError,
  type Column,
  type ColumnsResult,
  type TableParams,
} from "@beekeeperstudio/client";
import _ from "lodash";
import type { ExtendedTableColumn } from "@/lib/db/models";
import type { McpTool } from "@beekeeperstudio/rpc";
import { z } from "zod";
import { connectionProp, schemaProp, tableProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";

export const listTableColumnsParamsSchema = z.object({
  token: tokenProp,
  name: tableProp,
  schema: schemaProp.optional(),
});

export async function listTableColumns(
  params: TableParams,
  context: CliRequestContext,
): Promise<ColumnsResult> {
  const entity = await context.state.connection.entityExists(
    params.name,
    params.schema,
  );
  if (!entity) {
    throw new CliError(
      "NOT_FOUND",
      `No table or view named "${params.name}"${params.schema ? ` in schema "${params.schema}"` : ""}.`,
      {
        hint: "Run `bks tables` or `bks views` to see the available names.",
        mcpHint:
          "Call `list_tables` or `list_views` to see the available names.",
      },
    );
  }

  const columns = await (entity.entityType === "materialized-view"
    ? context.state.connection.listMaterializedViewColumns(
        params.name,
        params.schema,
      )
    : context.state.connection.listTableColumns(params.name, params.schema));

  return {
    columns: columns.map((column: Partial<ExtendedTableColumn>) => {
      return _.omitBy(
        {
          name: column.columnName,
          dataType: column.dataType,
          nullable: column.nullable,
          defaultValue: column.defaultValue,
          primaryKey: column.primaryKey,
          comment: column.comment,
          ordinalPosition: column.ordinalPosition,
          generated: column.generated,
          array: column.array,
          enumValues: column.enumValues,
        },
        _.isUndefined,
      ) as Column;
    }),
  };
}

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
