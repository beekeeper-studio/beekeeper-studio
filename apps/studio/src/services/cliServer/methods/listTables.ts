import type { TablesParams, TablesResult } from "@beekeeperstudio/client";
import type { CliRequestContext } from "../types";
import { z } from "zod";
import type { McpTool } from "@beekeeperstudio/rpc";
import { connectionProp, schemaProp } from "../mcpHelpers";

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
