import {
  type TableParams,
  type TriggersResult,
} from "@/cli/protocol";
import type { McpTool } from "@/lib/rpc";
import { z } from "zod";
import {
  connectionProp,
  schemaProp,
  tableProp,
  tokenProp,
} from "@/cli/params";
import type { CliRequestContext } from "../types";

export const listTableTriggersParamsSchema = z.object({
  token: tokenProp,
  name: tableProp,
  schema: schemaProp.optional(),
});

export const listTableTriggersTool: McpTool = {
  name: "list_table_triggers",
  title: "List table triggers",
  description: "List the triggers of a table. Views have none.",
  inputSchema: listTableTriggersParamsSchema
    .omit({ token: true })
    .safeExtend({ connection: connectionProp.optional() }),
  annotations: {
    readOnlyHint: true,
    openWorldHint: false,
    title: "List table triggers",
  },
};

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
