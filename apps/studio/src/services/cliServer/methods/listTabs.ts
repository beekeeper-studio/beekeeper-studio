import type { TabsParams, TabsResult } from "@/cli/protocol";
import { z } from "zod";
import { tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";
import { normalizeTab } from "../helpers";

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

export const listTabsParamsSchema = z.object({ token: tokenProp });
