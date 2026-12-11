import type { TableParams, IndexesResult } from "@beekeeperstudio/rpc";
import type { CliRequestContext } from "../types";
import { findTable } from "../helpers";

import { z } from "zod";
import {
  type McpTool,
  READ_ONLY,
  tableProperties,
} from "../mcp/toolShared";

export async function listTableIndexes(
  params: TableParams,
  context: CliRequestContext,
): Promise<IndexesResult> {
  const { state } = context;
  const table = await findTable(params, context);
  if (table.entityType !== "table") {
    return { ...table, indexes: [] };
  }
  const indexes = await state.connection.listTableIndexes(
    table.name,
    table.schema,
  );
  return { ...table, indexes };
}

export const listTableIndexesTool: McpTool = {
  method: "listTableIndexes",
  name: "list_table_indexes",
  title: "List table indexes",
  description: "List the indexes of a table. Views have none.",
  inputSchema: z.strictObject(tableProperties),
  annotations: { ...READ_ONLY, title: "List table indexes" },
};
