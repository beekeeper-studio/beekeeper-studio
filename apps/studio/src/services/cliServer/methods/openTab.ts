import {
  TAB_TYPES,
  type OpenTabParams,
  type OpenTabResult,
} from "@beekeeperstudio/client";
import { z } from "zod";
import { tokenProp } from "@/cli/params";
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
  token: tokenProp,
  tab: z
    .enum(TAB_TYPES, {
      error: (issue) =>
        `Unknown tab type "${issue.input}". Tab types: ${TAB_TYPES.join(", ")}.`,
    })
    .describe("Type of tab."),
  sql: z.string().describe("SQL to put in the tab.").optional(),
});
