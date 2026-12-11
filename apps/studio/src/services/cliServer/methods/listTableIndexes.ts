import type { TableParams, IndexesResult } from "@beekeeperstudio/rpc";
import type { CliRequestContext } from "../types";
import { findTable } from "../helpers";

import {
  simpleMcpTool,
  READ_ONLY,
  tableProperties,
  tableTarget,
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

export const listTableIndexesTool = simpleMcpTool({
  name: "list_table_indexes",
  title: "List table indexes",
  description: "List the indexes of a table. Views have none.",
  inputSchema: {
    type: "object",
    properties: tableProperties,
    required: ["name"],
    additionalProperties: false,
  },
  annotations: { ...READ_ONLY, title: "List table indexes" },
  handle: (args, context) =>
    listTableIndexes({ ...args, ...tableTarget(args) }, context),
});
