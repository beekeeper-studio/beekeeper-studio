import type { TablesParams, TablesResult } from "@/cli/protocol";
import { z } from "zod";
import { schemaProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";
import { z } from "zod";
import type { McpTool } from "@beekeeperstudio/rpc";
import { connectionProp, schemaProp } from "../mcpHelpers";

export const listTablesParamsSchema = z.object({
  token: tokenProp,
  schema: schemaProp.optional(),
});

export async function listTables(
  params: TablesParams,
  context: CliRequestContext,
): Promise<TablesResult> {
  const tables = await context.state.connection.listTables({
    schema: params.schema ?? null,
  });
  return {
    tables: tables.map((t) => ({
      schema: t.schema || undefined,
      name: t.name,
      entityType: "table" as const,
    })),
  };
}

export const listTablesTool: McpTool = {
  name: "list_tables",
  title: "List tables",
  description: "List the tables in the database.",
  inputSchema: z.strictObject({
    connection: connectionProp,
    schema: schemaProp,
  }),
  annotations: {
    readOnlyHint: true,
    openWorldHint: false,
    title: "List tables",
  },
};
