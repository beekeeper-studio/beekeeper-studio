import type { TabsParams, TabsResult } from "@beekeeperstudio/client";
import type { CliRequestContext } from "../types";
import { toTabSummary } from "../helpers";

export async function listTabs(
  _params: TabsParams,
  context: CliRequestContext,
): Promise<TabsResult> {
  // The SQL and filters are read with getTab, which needs its own permission.
  const tabs = await context.state.rendererClient.request(
    "tabs/list",
    {},
  );
  return { tabs: tabs.map(toTabSummary) };
}
