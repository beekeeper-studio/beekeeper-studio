import type { TableParams, TriggersResult } from "@beekeeperstudio/client";
import { z } from "zod";
import type { CliRequestContext } from "../types";
import { findTable } from "../helpers";
import type { McpTool } from "@beekeeperstudio/rpc";
import { connectionProp } from "../mcpHelpers";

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

export const listTableTriggersParamsSchema = z.object({
  name: z
    .string()
    .min(1, { error: "A table or view name is needed." })
    .describe("Table or view name."),
  schema: z.string().describe("Schema of the table or view.").optional(),
});

export const listTableTriggersTool: McpTool = {
  name: "list_table_triggers",
  title: "List table triggers",
  description: "List the triggers of a table. Views have none.",
  inputSchema: listTableTriggersParamsSchema
    .safeExtend({ connection: connectionProp })
    .strict(),
  annotations: {
    readOnlyHint: true,
    openWorldHint: false,
    title: "List table triggers",
  },
};
