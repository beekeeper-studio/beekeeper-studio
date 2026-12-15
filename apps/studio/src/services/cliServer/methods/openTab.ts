import {
  TAB_TYPES,
  type OpenTabParams,
  type OpenTabResult,
} from "@beekeeperstudio/client";
import type { McpTool } from "@beekeeperstudio/rpc";
import { z } from "zod";
import { connectionProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";

export async function openTab(
  params: OpenTabParams,
  context: CliRequestContext,
): Promise<OpenTabResult> {
  const tabId = await context.state.rendererClient.request("coreTabs/openTab", {
    tab: params.tab,
    sql: params.sql,
  });
  return { tabId };
}

export const openTabParamsSchema = z.object({
  token: tokenProp,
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
    .omit({ token: true })
    .safeExtend({ connection: connectionProp.optional() }),
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    openWorldHint: false,
    title: "Open a tab",
  },
};
