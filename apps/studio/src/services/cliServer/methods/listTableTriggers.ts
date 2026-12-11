import type { TableParams, TriggersResult } from "@beekeeperstudio/rpc";
import type { CliRequestContext } from "../types";
import { findTable } from "../helpers";

import { z } from "zod";
import {
  type McpTool,
  READ_ONLY,
  tableProperties,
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

export const listTableTriggersTool: McpTool = {
  method: "listTableTriggers",
  name: "list_table_triggers",
  title: "List table triggers",
  description: "List the triggers of a table. Views have none.",
  inputSchema: z.strictObject(tableProperties),
  annotations: { ...READ_ONLY, title: "List table triggers" },
};
