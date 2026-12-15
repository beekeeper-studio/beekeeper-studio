import {
  CliError,
  type IndexesResult,
  type TableParams,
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

export const listTableIndexesParamsSchema = z.object({
  token: tokenProp,
  name: tableProp,
  schema: schemaProp.optional(),
});

export async function listTableIndexes(
  params: TableParams,
  context: CliRequestContext,
): Promise<IndexesResult> {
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
  const indexes = await context.state.connection.listTableIndexes(
    params.name,
    params.schema,
  );
  return { indexes };
}

export const listTableIndexesParamsSchema = z.object({
  token: tokenProp,
  name: tableProp,
  schema: schemaProp.optional(),
});

export const listTableIndexesTool: McpTool = {
  name: "list_table_indexes",
  title: "List table indexes",
  description: "List the indexes of a table. Views have none.",
  inputSchema: listTableIndexesParamsSchema
    .omit({ token: true })
    .safeExtend({ connection: connectionProp.optional() }),
  annotations: {
    readOnlyHint: true,
    openWorldHint: false,
    title: "List table indexes",
  },
};
