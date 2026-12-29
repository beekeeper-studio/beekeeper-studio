import {
  type KeysResult,
  type TableParams,
} from "@/cli/protocol";
import type { McpTool } from "@/lib/rpc";
import _ from "lodash";
import { z } from "zod";
import { connectionProp, schemaProp, tableProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";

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
