import {
  CliError,
  type CloseTabResult,
  type TabParams,
} from "@/cli/protocol";
import { z } from "zod";
import { tabIdProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";
import { findOpenTab, tabIdSchema } from "../helpers";
import type { McpTool } from "@beekeeperstudio/rpc";
import { connectionProp, tabIdProp } from "../mcp/toolShared";

export const closeTabParamsSchema = z.object({
  token: tokenProp,
  tabId: tabIdProp,
});

export async function closeTab(
  params: TabParams,
  context: CliRequestContext,
): Promise<CloseTabResult> {
  const exists = await context.state.rendererClient.request("tabs/exists", {
    tabId: params.tabId,
  });
  if (!exists) {
    throw new CliError(
      "NOT_FOUND",
      `No open tab with id ${params.tabId}. List the open tabs to see their ids.`,
    );
  }
  const closed = await context.state.rendererClient.request(
    "coreTabs/closeTab",
    { tabId: params.tabId },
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
