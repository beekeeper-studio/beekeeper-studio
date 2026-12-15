import type { SchemasParams, SchemasResult } from "@beekeeperstudio/client";
import type { McpTool } from "@beekeeperstudio/rpc";
import { z } from "zod";
import { connectionProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";

export const listSchemasParamsSchema = z.object({ token: tokenProp });

export async function listSchemas(
  _params: SchemasParams,
  context: CliRequestContext,
): Promise<SchemasResult> {
  const schemas = await context.state.connection.listSchemas();
  return { schemas: schemas || [] };
}

export const listSchemasParamsSchema = z.object({
  token: tokenProp,
});

export const listSchemasTool: McpTool = {
  name: "list_schemas",
  title: "List schemas",
  description: "List the schemas in the database.",
  inputSchema: listSchemasParamsSchema
    .omit({ token: true })
    .safeExtend({ connection: connectionProp.optional() }),
  annotations: {
    readOnlyHint: true,
    openWorldHint: false,
    title: "List schemas",
  },
};
