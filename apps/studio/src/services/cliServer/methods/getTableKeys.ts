import type { TableParams, KeysResult } from "@beekeeperstudio/client";
import { z } from "zod";
import _ from "lodash";
import { schemaProp, tableProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";
import { findTable } from "../helpers";

export async function getTableKeys(
  params: TableParams,
  context: CliRequestContext,
): Promise<KeysResult> {
  const table = await findTable(params, context);
  if (table.entityType !== "table") {
    return { ...table, primaryKeys: [], foreignKeys: [] };
  }
  const primaryKeys = await context.state.connection.getPrimaryKeys(
    table.name,
    table.schema,
  );
  const foreignKeys = await context.state.connection.getTableKeys(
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
  token: tokenProp,
  name: tableProp,
  schema: schemaProp.optional(),
});
