import type { TableParams, IndexesResult } from "@/cli/protocol";
import { z } from "zod";
import { schemaProp, tableProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";
import { findTable } from "../helpers";
import type { McpTool } from "@beekeeperstudio/rpc";
import { connectionProp } from "../mcpHelpers";

export const listTableIndexesParamsSchema = z.object({
  token: tokenProp,
  name: tableProp,
  schema: schemaProp.optional(),
});

export async function listTableIndexes(
  params: TableParams,
  context: CliRequestContext,
): Promise<IndexesResult> {
  const schema = params.schema ?? context.state.defaultSchema;
  const indexes = await context.state.connection.listTableIndexes(
    params.name,
    schema,
  );
  return { indexes };
}

export const listTableIndexesParamsSchema = z.object({
  name: z
    .string()
    .min(1, { error: "A table or view name is needed." })
    .describe("Table or view name."),
  schema: z.string().describe("Schema of the table or view.").optional(),
});

export const listTableIndexesTool: McpTool = {
  name: "list_table_indexes",
  title: "List table indexes",
  description: "List the indexes of a table. Views have none.",
  inputSchema: listTableIndexesParamsSchema
    .safeExtend({ connection: connectionProp })
    .strict(),
  annotations: {
    readOnlyHint: true,
    openWorldHint: false,
    title: "List table indexes",
  },
};
