import {
  TAB_TYPES,
  type TabType,
  CliError,
  type OpenTabParams,
  type OpenTabResult,
} from "@beekeeperstudio/rpc";
import type { CliRequestContext } from "../types";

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
  name: "open_tab",
  title: "Open a tab",
  description:
    "Open a new query tab in Beekeeper Studio and switch to it, prefilled with SQL for the user to review and run. The SQL is not run.",
  inputSchema: {
    type: "object",
    properties: {
      connection: connectionProperty,
      tab: {
        type: "string",
        enum: [...TAB_TYPES],
        description: "Type of tab. query when left out.",
      },
      sql: { type: "string", description: "SQL to put in the tab." },
    },
    required: [],
    additionalProperties: false,
  },
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    openWorldHint: false,
    title: "Open a tab",
  },
  async run(session, args, context) {
    const tab: TabType = args.tab ?? "query";
    const { value } = await session.run(args.connection, context, "openTab", {
      tab,
      sql: args.sql,
    });
    return `Opened ${tab} tab ${value.tabId} in Beekeeper Studio.`;
  },
};
