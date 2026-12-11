import type { TableParams, TriggersResult } from "@beekeeperstudio/rpc";
import type { CliRequestContext } from "../types";
import { findTable } from "../helpers";

import {
  simpleMcpTool,
  READ_ONLY,
  tableProperties,
  tableTarget,
} from "../mcp/toolShared";

export async function listTableTriggers(
  params: TableParams,
  context: CliRequestContext,
): Promise<TriggersResult> {
  const { state } = context;
  const table = await findTable(params, context);
  if (table.entityType !== "table") {
    return { ...table, triggers: [] };
  }
  const triggers = await state.connection.listTableTriggers(
    table.name,
    table.schema,
  );
  return { ...table, triggers };
}

export const listTableTriggersTool = simpleMcpTool({
  name: "list_table_triggers",
  title: "List table triggers",
  description: "List the triggers of a table. Views have none.",
  inputSchema: {
    type: "object",
    properties: tableProperties,
    required: ["name"],
    additionalProperties: false,
  },
  annotations: { ...READ_ONLY, title: "List table triggers" },
  handle: (args, context) =>
    listTableTriggers({ ...args, ...tableTarget(args) }, context),
});
