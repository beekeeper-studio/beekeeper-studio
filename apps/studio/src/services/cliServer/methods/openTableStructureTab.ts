import type {
  OpenTabResult,
  OpenTableStructureTabParams,
} from "@beekeeperstudio/client";
import { z } from "zod";
import { schemaProp, tableProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";
import { findTable } from "../helpers";

export async function openTableStructureTab(
  params: OpenTableStructureTabParams,
  context: CliRequestContext,
): Promise<OpenTabResult> {
  const table = await findTable(params, context);
  const tabId = await context.state.rendererClient.request(
    "coreTabs/openTableStructureTab",
    { name: table.name, schema: table.schema, entityType: table.entityType },
  );
  return { tabId };
}

export const openTableStructureTabParamsSchema = z.object({
  token: tokenProp,
  name: tableProp,
  schema: schemaProp.optional(),
});
