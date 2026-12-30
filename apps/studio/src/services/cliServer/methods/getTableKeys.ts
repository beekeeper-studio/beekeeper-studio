import {
  type KeysResult,
  type TableParams,
} from "@/cli/protocol";
import _ from "lodash";
import { z } from "zod";
import { schemaProp, tableProp, tokenProp } from "@/cli/params";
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
