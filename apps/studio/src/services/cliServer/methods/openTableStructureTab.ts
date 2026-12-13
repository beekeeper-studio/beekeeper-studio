import type {
  OpenTabResult,
  OpenTableStructureTabParams,
} from "@beekeeperstudio/client";
import { z } from "zod";
import type { CliRequestContext } from "../types";
import { findTable, tableNameSchema } from "../helpers";
import type { McpTool } from "@beekeeperstudio/rpc";
import { connectionProp } from "../mcp/toolShared";

export async function openTableStructureTab(
  params: OpenTableStructureTabParams,
  context: CliRequestContext,
): Promise<OpenTabResult> {
  const table = await findTable(params, context);
  const tabId = await context.state.rendererClient.request(
    "coreTabs/openTableStructureTab",
    { name: table.name, schema: table.schema, entityType: table.entityType },
  );
  return { tabId };
}

export const openTableStructureTabParamsSchema = z.object({
  name: tableNameSchema,
});

export const openTableStructureTabTool: McpTool = {
  name: "open_table_structure_tab",
  title: "Open a table structure tab",
  description:
    "Open the structure of a table or view (columns, indexes, relations) in a tab in Beekeeper Studio and switch to it.",
  inputSchema: openTableStructureTabParamsSchema
    .safeExtend({
      schema: z.string().describe("Schema of the table or view.").optional(),
      connection: connectionProp,
    })
    .strict(),
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    openWorldHint: false,
    title: "Open a table structure tab",
  },
};
