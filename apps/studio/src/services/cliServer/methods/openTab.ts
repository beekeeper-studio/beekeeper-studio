import {
  TAB_TYPES,
  CliError,
  type OpenTabParams,
  type OpenTabResult,
} from "@beekeeperstudio/rpc";
import type { CliRequestContext } from "../types";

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
