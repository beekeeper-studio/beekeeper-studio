import {
  TAB_TYPES,
  type OpenTabParams,
  type OpenTabResult,
} from "@beekeeperstudio/client";
import { z } from "zod";
import type { CliRequestContext } from "../types";

export async function openTab(
  params: OpenTabParams,
  context: CliRequestContext,
): Promise<OpenTabResult> {
  const tabId = await context.state.rendererClient.request("coreTabs/openTab", {
    tab: params.tab,
    sql: params.sql,
  });
  return { tabId };
}

export const openTabParamsSchema = z.object({
  tab: z.unknown().refine(
    (tab) => (TAB_TYPES as readonly unknown[]).includes(tab),
    {
      error: (issue) => `Unknown tab type "${issue.input}".`,
      params: { hint: `Tab types: ${TAB_TYPES.join(", ")}.` },
    },
  ).describe("Type of tab."),
});
