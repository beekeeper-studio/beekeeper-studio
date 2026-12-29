import {
  CliError,
  type OpenTabResult,
  type OpenTableStructureTabParams,
} from "@/cli/protocol";
import type { McpTool } from "@/lib/rpc";
import { z } from "zod";
import { connectionProp, schemaProp, tableProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";

export const openTableStructureTabParamsSchema = z.object({
  token: tokenProp,
  name: tableProp,
  schema: schemaProp.optional(),
});

export const openTableStructureTabTool: McpTool = {
  name: "open_table_structure_tab",
  title: "Open a table structure tab",
  description:
    "Open the structure of a table or view (columns, indexes, relations) in a tab in Beekeeper Studio and switch to it.",
  inputSchema: openTableStructureTabParamsSchema
    .omit({ token: true })
    .safeExtend({ connection: connectionProp.optional() }),
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    openWorldHint: false,
    title: "Open a table structure tab",
  },
};

export async function openTableStructureTab(
  params: OpenTableStructureTabParams,
  context: CliRequestContext,
): Promise<OpenTabResult> {
  const entity = await context.state.connection.entityExists(
    params.name,
    params.schema,
  );
  if (!entity) {
    throw new CliError(
      "NOT_FOUND",
      `No table or view named "${params.name}"${params.schema ? ` in schema "${params.schema}"` : ""}. ` +
        "List the tables or views to see the available names.",
    );
  }
  const tabId = await context.state.rendererClient.request(
    "coreTabs/openTableStructureTab",
    { name: entity.name, schema: entity.schema, entityType: entity.entityType },
  );
  return { tabId };
}
