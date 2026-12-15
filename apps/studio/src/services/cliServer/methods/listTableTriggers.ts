import {
  CliError,
  type TableParams,
  type TriggersResult,
} from "@beekeeperstudio/client";
import type { McpTool } from "@beekeeperstudio/rpc";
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

export async function listTableTriggers(
  params: TableParams,
  context: CliRequestContext,
): Promise<TriggersResult> {
  if (
    !(await context.state.connection.tableExists(params.name, params.schema))
  ) {
    throw new CliError(
      "NOT_FOUND",
      `No table named "${params.name}"${params.schema ? ` in schema "${params.schema}"` : ""}.`,
      {
        hint: "Run `bks tables` to see the available names.",
        mcpHint: "Call `list_tables` to see the available names.",
      },
    );
  }
  const triggers = await context.state.connection.listTableTriggers(
    params.name,
    params.schema,
  );
  return { triggers };
}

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
