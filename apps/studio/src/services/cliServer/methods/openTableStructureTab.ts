import type {
  OpenTabResult,
  OpenTableStructureTabParams,
} from "@/cli/protocol";
import { z } from "zod";
import { schemaProp, tableProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";
import { findEntity } from "../helpers";

export async function openTableStructureTab(
  params: OpenTableStructureTabParams,
  context: CliRequestContext,
): Promise<OpenTabResult> {
  const table = await findEntity(
    context.state.connection,
    params.name,
    params.schema,
  );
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
