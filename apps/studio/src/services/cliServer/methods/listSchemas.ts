import type { SchemasParams, SchemasResult } from "@beekeeperstudio/rpc";
import type { CliRequestContext } from "../types";

import { z } from "zod";
import { type McpTool, READ_ONLY, connectionProperty } from "../mcp/toolShared";

export async function listSchemas(
  _params: SchemasParams,
  context: CliRequestContext,
): Promise<SchemasResult> {
  const schemas = await context.state.connection.listSchemas();
  return { schemas: schemas || [] };
}

export const listSchemasTool: McpTool = {
  method: "listSchemas",
  name: "list_schemas",
  title: "List schemas",
  description: "List the schemas in the database.",
  inputSchema: z.strictObject({
    connection: connectionProperty,
  }),
  annotations: { ...READ_ONLY, title: "List schemas" },
};
