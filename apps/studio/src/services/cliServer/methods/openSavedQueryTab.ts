import type {
  OpenSavedQueryTabParams,
  OpenTabResult,
} from "@beekeeperstudio/client";
import type { CliRequestContext } from "../types";
import { findSavedQuery } from "../helpers";
import { getSavedQueryParamsSchema } from "./getSavedQuery";

export async function openSavedQueryTab(
  params: OpenSavedQueryTabParams,
  context: CliRequestContext,
): Promise<OpenTabResult> {
  const query = await findSavedQuery(Number(params.id));
  const tabId = await context.state.rendererClient.request(
    "coreTabs/openSavedQueryTab",
    { id: query.id, title: query.title },
  );
  return { tabId };
}

export const openSavedQueryTabParamsSchema = getSavedQueryParamsSchema;
