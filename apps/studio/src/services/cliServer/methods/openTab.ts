import {
  TAB_TYPES,
  type OpenTabParams,
  type OpenTabResult,
} from "@/cli/protocol";
import { z } from "zod";
import { tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";
import type { McpTool } from "@beekeeperstudio/rpc";
import {
  connectionProperty,
} from "../mcp/toolShared";

export const openTabParamsSchema = z.object({
  tab: z
    .enum(TAB_TYPES, {
      error: (issue) =>
        `Unknown tab type "${issue.input}". Tab types: ${TAB_TYPES.join(", ")}.`,
    })
    .describe("Type of tab."),
  sql: z.string().describe("SQL to put in the tab.").optional(),
});

export const openTabTool: McpTool = {
  name: "open_tab",
  title: "Open a tab",
  description:
    "Open a new query tab in Beekeeper Studio and switch to it, prefilled with SQL for the user to review and run. The SQL is not run.",
  inputSchema: openTabParamsSchema
    .safeExtend({ connection: connectionProperty })
    .strict(),
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    openWorldHint: false,
    title: "Open a tab",
  },
};
