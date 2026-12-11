import type { TablesParams, TablesResult } from "@beekeeperstudio/rpc";
import type { CliRequestContext } from "../types";

import {
  simpleMcpTool,
  READ_ONLY,
  connectionProperty,
  schemaProperty,
} from "../mcp/toolShared";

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

export const listTablesTool = simpleMcpTool({
  name: "list_tables",
  title: "List tables",
  description: "List the tables in the database.",
  inputSchema: {
    type: "object",
    properties: { connection: connectionProperty, schema: schemaProperty },
    required: [],
    additionalProperties: false,
  },
  annotations: { ...READ_ONLY, title: "List tables" },
  handle: listTables,
});
