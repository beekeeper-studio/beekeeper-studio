import {
  type KeysResult,
  type TableParams,
} from "@/cli/protocol";
import _ from "lodash";
import { z } from "zod";
import { schemaProp, tableProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";
import { findTable } from "../helpers";
import type { McpTool } from "@beekeeperstudio/rpc";
import { connectionProp } from "../mcpHelpers";

export const getTableKeysParamsSchema = z.object({
  token: tokenProp,
  name: tableProp,
  schema: schemaProp.optional(),
});

export async function getTableKeys(
  params: TableParams,
  context: CliRequestContext,
): Promise<KeysResult> {
  const schema = params.schema ?? context.state.defaultSchema;
  const primaryKeys = await context.state.connection.getPrimaryKeys(
    params.name,
    schema,
  );
  const foreignKeys = await context.state.connection.getOutgoingKeys(
    params.name,
    schema,
  );
  return {
    primaryKeys: _.sortBy(primaryKeys, "position"),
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
