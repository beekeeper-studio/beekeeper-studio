import type { SchemasParams, SchemasResult } from "@beekeeperstudio/rpc";
import type { CliRequestContext } from "../types";

import { simpleMcpTool, READ_ONLY, connectionProperty } from "../mcp/toolShared";

export async function listSchemas(
  _params: SchemasParams,
  context: CliRequestContext,
): Promise<SchemasResult> {
  const schemas = await context.state.connection.listSchemas();
  return { schemas: schemas || [] };
}

export const listSchemasTool = simpleMcpTool({
  name: "list_schemas",
  title: "List schemas",
  description: "List the schemas in the database.",
  inputSchema: {
    type: "object",
    properties: { connection: connectionProperty },
    required: [],
    additionalProperties: false,
  },
  annotations: { ...READ_ONLY, title: "List schemas" },
  handle: listSchemas,
});
