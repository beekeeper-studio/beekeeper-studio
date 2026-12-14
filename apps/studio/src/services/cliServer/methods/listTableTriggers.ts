import type { TableParams, TriggersResult } from "@/cli/protocol";
import { z } from "zod";
import { schemaProp, tableProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";
import { findTable } from "../helpers";
import type { McpTool } from "@beekeeperstudio/rpc";
import { connectionProp } from "../mcpHelpers";

export const listTableTriggersParamsSchema = z.object({
  token: tokenProp,
  name: tableProp,
  schema: schemaProp.optional(),
});

export async function listTableTriggers(
  params: TableParams,
  context: CliRequestContext,
): Promise<TriggersResult> {
  const schema = params.schema ?? context.state.defaultSchema;
  const triggers = await context.state.connection.listTableTriggers(
    params.name,
    schema,
  );
  return { triggers };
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
