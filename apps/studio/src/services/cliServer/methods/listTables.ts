import type { TablesParams, TablesResult } from "@beekeeperstudio/client";
import type { McpTool } from "@beekeeperstudio/rpc";
import { z } from "zod";
import { connectionProp, tokenProp, schemaProp } from "@/cli/params";
import type { CliRequestContext } from "../types";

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

export const listTablesParamsSchema = z.object({
  token: tokenProp,
  schema: schemaProp.optional(),
});

export const listTablesTool: McpTool = {
  name: "list_tables",
  title: "List tables",
  description: "List the tables in the database.",
  inputSchema: listTablesParamsSchema
    .omit({ token: true })
    .safeExtend({ connection: connectionProp.optional() }),
  annotations: {
    readOnlyHint: true,
    openWorldHint: false,
    title: "List tables",
  },
};
