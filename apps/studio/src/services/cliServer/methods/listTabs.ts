import type { TabsParams, TabsResult } from "@/cli/protocol";
import { z } from "zod";
import type { CliRequestContext } from "../types";
import { toTabSummary } from "../helpers";
import type { McpTool } from "@beekeeperstudio/rpc";
import { connectionProp } from "../mcpHelpers";

export const listTabsParamsSchema = z.object({ token: tokenProp });

export async function listTabs(
  _params: TabsParams,
  context: CliRequestContext,
): Promise<TabsResult> {
  // The SQL and filters are read with getTab, which needs its own permission.
  const tabs = await context.state.rendererClient.request(
    "tabs/list",
    {},
  );
  return { tabs: tabs.map(normalizeTab) };
}

export const listTabsTool: McpTool = {
  name: "list_tabs",
  title: "List tabs",
  description:
    "List the tabs open in Beekeeper Studio on this connection, with each one's id, type and title. Use get_tab for a tab's SQL and filters.",
  inputSchema: z.strictObject({
    connection: connectionProp,
  }),
  annotations: {
    readOnlyHint: true,
    openWorldHint: false,
    title: "List tabs",
  },
};
