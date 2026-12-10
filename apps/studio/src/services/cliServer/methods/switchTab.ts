import { CliError, type SwitchTabParams } from "@beekeeperstudio/rpc";
import type { CliRequestContext } from "../types";

export async function switchTab(
  params: SwitchTabParams,
  context: CliRequestContext,
): Promise<void> {
  if (!params.tabId) {
    throw new CliError("USAGE", "switch-tab needs the id of a tab.");
  }
  await context.state.rendererClient.request("coreTabs/switchTab", {
    tabId: params.tabId,
  });
}
