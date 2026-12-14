import type { SchemasParams, SchemasResult } from "@beekeeperstudio/client";
import type { CliRequestContext } from "../types";
import { z } from "zod";
import type { McpTool } from "@beekeeperstudio/rpc";
import { connectionProp } from "../mcpHelpers";

export async function listSchemas(
  _params: SchemasParams,
  context: CliRequestContext,
): Promise<SchemasResult> {
  const schemas = await context.state.connection.listSchemas();
  return { schemas: schemas || [] };
}

export const listSchemasTool: McpTool = {
  name: "list_schemas",
  title: "List schemas",
  description: "List the schemas in the database.",
  inputSchema: z.strictObject({
    connection: connectionProp,
  }),
  annotations: {
    readOnlyHint: true,
    openWorldHint: false,
    title: "List schemas",
  },
};
