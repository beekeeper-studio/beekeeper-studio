import type { TabParams, TabResult } from "@beekeeperstudio/client";
import { z } from "zod";
import type { CliRequestContext } from "../types";
import { findOpenTab, tabIdSchema } from "../helpers";
import type { McpTool } from "@beekeeperstudio/rpc";
import { connectionProp, tabIdProp } from "../mcpHelpers";

export async function getTab(
  params: TabParams,
  context: CliRequestContext,
): Promise<TabResult> {
  return { tab: await findOpenTab(context, Number(params.tabId)) };
}

export const getTabParamsSchema = z.object({ tabId: tabIdSchema });

export const getTabTool: McpTool = {
  name: "get_tab",
  title: "Get a tab",
  description:
    "Get an open tab, with the SQL in a query tab's editor or the filters of a table tab.",
  inputSchema: getTabParamsSchema
    .safeExtend({ tabId: tabIdProp, connection: connectionProp })
    .strict(),
  annotations: {
    readOnlyHint: true,
    openWorldHint: false,
    title: "Get a tab",
  },
};
