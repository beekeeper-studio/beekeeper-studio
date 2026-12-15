import {
  CliError,
  type CloseTabResult,
  type TabParams,
} from "@/cli/protocol";
import { z } from "zod";
import { tabIdProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";
import type { McpTool } from "@beekeeperstudio/rpc";
import { connectionProp, tabIdProp, tokenProp } from "@/cli/params";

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
    throw new CliError("NOT_FOUND", `No open tab with id ${params.tabId}.`, {
      hint: "Run `bks tab list` to see the open tabs.",
      mcpHint: "Call `list_tabs` to see the open tabs.",
    });
  }

  const closed = await context.state.rendererClient.request(
    "coreTabs/closeTab",
    { tabId: params.tabId },
  );

  return { closed };
}

export const closeTabParamsSchema = z.object({
  token: tokenProp,
  tabId: tabIdProp,
});

export const closeTabTool: McpTool = {
  name: "close_tab",
  title: "Close a tab",
  description: "Close an open tab in Beekeeper Studio.",
  inputSchema: closeTabParamsSchema
    .omit({ token: true })
    .safeExtend({ connection: connectionProp.optional() }),
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    openWorldHint: false,
    title: "Close a tab",
  },
};
