import {
  TAB_TYPES,
  CliError,
  type OpenTabParams,
  type OpenTabResult,
} from "@beekeeperstudio/rpc";
import type { CliRequestContext } from "../types";

import { z } from "zod";
import { type McpTool, connectionProperty } from "../mcp/toolShared";

export async function openTab(
  params: OpenTabParams,
  context: CliRequestContext,
): Promise<OpenTabResult> {
  const tab = params.tab;
  if (!(TAB_TYPES as readonly string[]).includes(tab)) {
    throw new CliError("USAGE", `Unknown tab type "${tab}".`, {
      hint: `Tab types: ${TAB_TYPES.join(", ")}.`,
    });
  }
  const tabId = await context.state.rendererClient.request("coreTabs/openTab", {
    tab,
    sql: params.sql,
  });
  return { tabId };
}

export const openTabTool: McpTool = {
  method: "openTab",
  name: "open_tab",
  title: "Open a tab",
  description:
    "Open a new query tab in Beekeeper Studio and switch to it, prefilled with SQL for the user to review and run. The SQL is not run.",
  inputSchema: z.strictObject({
    connection: connectionProperty,
    tab: z.enum(TAB_TYPES).describe("Type of tab."),
    sql: z.string().describe("SQL to put in the tab.").optional(),
  }),
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    openWorldHint: false,
    title: "Open a tab",
  },
};
