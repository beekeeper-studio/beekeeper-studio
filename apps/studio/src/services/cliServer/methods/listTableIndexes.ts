import {
  type IndexesResult,
  type TableParams,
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
