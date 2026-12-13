import type {
  TabSummary,
  TabsParams,
  TabsResult,
} from "@beekeeperstudio/client";
import _ from "lodash";
import type { CliRequestContext } from "../types";

export async function listTabs(
  _params: TabsParams,
  context: CliRequestContext,
): Promise<TabsResult> {
  const tabs = await context.state.rendererClient.request(
    "coreTabs/listTabs",
    {},
  );
  // The SQL and filters are read with getTab, which needs its own permission.
  return {
    tabs: tabs.map((tab) => _.omit(tab, ["sql", "filters"]) as TabSummary),
  };
}
