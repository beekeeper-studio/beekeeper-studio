import type {
  OpenSavedQueryTabParams,
  OpenTabResult,
} from "@/cli/protocol";
import { z } from "zod";
import { savedQueryIdProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";
import { findSavedQuery } from "../helpers";

export const openSavedQueryTabParamsSchema = z.object({
  token: tokenProp,
  id: savedQueryIdProp,
});

export async function openSavedQueryTab(
  params: OpenSavedQueryTabParams,
  context: CliRequestContext,
): Promise<OpenTabResult> {
  const query = await findSavedQuery(params.id);
  const tabId = await context.state.rendererClient.request(
    "coreTabs/openSavedQueryTab",
    { id: query.id, title: query.title },
  );
  return { tabId };
}
