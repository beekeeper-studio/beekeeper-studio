import type {
  OpenSavedQueryTabParams,
  OpenTabResult,
} from "@beekeeperstudio/client";
import { z } from "zod";
import { savedQueryIdProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";
import { findSavedQuery } from "../helpers";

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

export const openSavedQueryTabParamsSchema = z.object({
  token: tokenProp,
  id: savedQueryIdProp,
});
