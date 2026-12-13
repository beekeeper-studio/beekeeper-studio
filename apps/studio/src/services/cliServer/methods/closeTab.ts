import type { CloseTabResult, TabParams } from "@beekeeperstudio/client";
import { z } from "zod";
import type { CliRequestContext } from "../types";
import { findOpenTab, tabIdSchema } from "../helpers";
import type { McpTool } from "@beekeeperstudio/rpc";
import { connectionProp, tabIdProp } from "../mcp/toolShared";

export async function closeTab(
  params: TabParams,
  context: CliRequestContext,
): Promise<CloseTabResult> {
  const tab = await findOpenTab(context, Number(params.tabId));
  const closed = await context.state.rendererClient.request(
    "coreTabs/closeTab",
    { tabId: tab.id },
  );
  return { closed };
}

export const closeTabParamsSchema = z.object({ tabId: tabIdSchema });

export const closeTabTool: McpTool = {
  name: "close_tab",
  title: "Close a tab",
  description: "Close an open tab in Beekeeper Studio.",
  inputSchema: closeTabParamsSchema
    .safeExtend({ tabId: tabIdProp, connection: connectionProp })
    .strict(),
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    openWorldHint: false,
    title: "Close a tab",
  },
};
