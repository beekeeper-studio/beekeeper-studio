import {
  CliError,
  type KeysResult,
  type TableParams,
} from "@beekeeperstudio/client";
import type { McpTool } from "@beekeeperstudio/rpc";
import { z } from "zod";
import { connectionProp, schemaProp, tableProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";

export const getTableKeysParamsSchema = z.object({
  token: tokenProp,
  name: tableProp,
  schema: schemaProp.optional(),
});

export async function getTableKeys(
  params: TableParams,
  context: CliRequestContext,
): Promise<KeysResult> {
  if (
    !(await context.state.connection.tableExists(params.name, params.schema))
  ) {
    throw new CliError(
      "NOT_FOUND",
      `No table named "${params.name}"${params.schema ? ` in schema "${params.schema}"` : ""}.`,
      {
        hint: "Run `bks tables` to see the available names.",
        mcpHint: "Call `list_tables` to see the available names.",
      },
    );
  }
  const primaryKeys = await context.state.connection.getPrimaryKeys(
    params.name,
    params.schema,
  );
  const foreignKeys = await context.state.connection.getTableKeys(
    params.name,
    params.schema,
  );
  return { primaryKeys, foreignKeys };
}

export const getTableKeysParamsSchema = z.object({
  token: tokenProp,
  name: tableProp,
  schema: schemaProp.optional(),
});

export const getTableKeysTool: McpTool = {
  name: "get_table_keys",
  title: "Get table keys",
  description:
    "Get the primary key and the foreign keys of a table. Views have none.",
  inputSchema: getTableKeysParamsSchema
    .omit({ token: true })
    .safeExtend({ connection: connectionProp.optional() }),
  annotations: {
    readOnlyHint: true,
    openWorldHint: false,
    title: "Get table keys",
  },
};
