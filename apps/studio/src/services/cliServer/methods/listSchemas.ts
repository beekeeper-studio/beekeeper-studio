import type { SchemasParams, SchemasResult } from "@/cli/protocol";
import { z } from "zod";
import { tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";
import { z } from "zod";
import type { McpTool } from "@beekeeperstudio/rpc";
import {
  READ_ONLY,
  connectionProperty,
} from "../mcp/toolShared";

export const listSchemasParamsSchema = z.object({ token: tokenProp });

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
    connection: connectionProperty,
  }),
  annotations: { ...READ_ONLY, title: "List schemas" },
};
