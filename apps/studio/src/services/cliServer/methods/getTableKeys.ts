import type { TableParams, KeysResult } from "@beekeeperstudio/rpc";
import _ from "lodash";
import type { CliRequestContext } from "../types";
import { findTable } from "../helpers";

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
