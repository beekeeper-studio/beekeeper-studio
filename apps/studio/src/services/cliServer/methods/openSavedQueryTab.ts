import {
  CliError,
  type OpenSavedQueryTabParams,
  type OpenTabResult,
} from "@/cli/protocol";
import type { McpTool } from "@/lib/rpc";
import { z } from "zod";
import { connectionProp, savedQueryIdProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";

export const openSavedQueryTabParamsSchema = z.object({
  token: tokenProp,
  id: savedQueryIdProp,
});

export const openSavedQueryTabTool: McpTool = {
  name: "open_saved_query_tab",
  title: "Open a saved query tab",
  description:
    "Open a saved query in a tab in Beekeeper Studio and switch to it. The SQL is not run.",
  inputSchema: openSavedQueryTabParamsSchema
    .omit({ token: true })
    .safeExtend({ connection: connectionProp.optional() }),
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    openWorldHint: false,
    title: "Open a saved query tab",
  },
};

export async function openSavedQueryTab(
  params: OpenSavedQueryTabParams,
  context: CliRequestContext,
): Promise<OpenTabResult> {
  const query = await context.appdb.FavoriteQuery.findOneBy({ id: params.id });
  if (!query) {
    throw new CliError(
      "NOT_FOUND",
      `No saved query with id ${params.id}. List the saved queries to see their ids.`,
    );
  }
  const tabId = await context.state.rendererClient.request(
    "coreTabs/openSavedQueryTab",
    { id: query.id, title: query.title },
  );
  return { tabId };
}
