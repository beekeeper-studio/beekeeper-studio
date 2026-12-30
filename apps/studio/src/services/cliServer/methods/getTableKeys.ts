import type { TableParams, KeysResult } from "@/cli/protocol";
import { z } from "zod";
import _ from "lodash";
import { schemaProp, tableProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";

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
    primaryKeys: _.sortBy(primaryKeys, "position").map((key) => key.columnName),
    foreignKeys,
  };
}

export const getTableKeysParamsSchema = z.object({
  token: tokenProp,
  name: tableProp,
  schema: schemaProp.optional(),
});
