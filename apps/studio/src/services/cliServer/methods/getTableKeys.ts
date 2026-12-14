import type { TableParams, KeysResult } from "@beekeeperstudio/client";
import { z } from "zod";
import _ from "lodash";
import type { CliRequestContext } from "../types";
import { findTable } from "../helpers";
import type { McpTool } from "@beekeeperstudio/rpc";
import { connectionProp } from "../mcpHelpers";

export async function getTableKeys(
  params: TableParams,
  context: CliRequestContext,
): Promise<KeysResult> {
  const { state } = context;
  const table = await findTable(params, context);
  if (table.entityType !== "table") {
    return { ...table, primaryKeys: [], foreignKeys: [] };
  }
  const primaryKeys = await state.connection.getPrimaryKeys(
    table.name,
    table.schema,
  );
  const foreignKeys = await state.connection.getTableKeys(
    table.name,
    table.schema,
  );
  return {
    ...table,
    primaryKeys: _.sortBy(primaryKeys, "position").map((key) => key.columnName),
    foreignKeys,
  };
}

export const getTableKeysParamsSchema = z.object({
  name: z
    .string()
    .min(1, { error: "A table or view name is needed." })
    .describe("Table or view name."),
  schema: z.string().describe("Schema of the table or view.").optional(),
});

export const getTableKeysTool: McpTool = {
  name: "get_table_keys",
  title: "Get table keys",
  description:
    "Get the primary key and the foreign keys of a table. Views have none.",
  inputSchema: getTableKeysParamsSchema
    .safeExtend({ connection: connectionProp })
    .strict(),
  annotations: {
    readOnlyHint: true,
    openWorldHint: false,
    title: "Get table keys",
  },
};
