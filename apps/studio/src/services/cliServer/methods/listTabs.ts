import type { TabsParams, TabsResult } from "@beekeeperstudio/client";
import type { McpTool } from "@beekeeperstudio/rpc";
import { z } from "zod";
import { connectionProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";
import { toTabSummary } from "../helpers";

export const listTabsParamsSchema = z.object({ token: tokenProp });

export async function listTabs(
  _params: TabsParams,
  context: CliRequestContext,
): Promise<TabsResult> {
  const tabs = await context.state.rendererClient.request(
    "tabs/list",
    {},
  );
  return { tabs: tabs.map(normalizeTab) };
}

export const listTabsParamsSchema = z.object({ token: tokenProp });

export const listTabsTool: McpTool = {
  name: "list_tabs",
  title: "List tabs",
  description:
    "List the tabs open in Beekeeper Studio on this connection, with each one's id, type and title. Use get_tab for a tab's SQL and filters.",
  inputSchema: listTabsParamsSchema
    .omit({ token: true })
    .safeExtend({ connection: connectionProp.optional() }),
  annotations: {
    readOnlyHint: true,
    openWorldHint: false,
    title: "List tabs",
  },
};
