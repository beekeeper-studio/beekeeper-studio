import {
  CliError,
  type OpenTabResult,
  type OpenTableStructureTabParams,
} from "@/cli/protocol";
import { z } from "zod";
import { schemaProp, tableProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";

export const openTableStructureTabParamsSchema = z.object({
  token: tokenProp,
  name: tableProp,
  schema: schemaProp.optional(),
});

export async function openTableStructureTab(
  params: OpenTableStructureTabParams,
  context: CliRequestContext,
): Promise<OpenTabResult> {
  const entity = await context.state.connection.entityExists(
    params.name,
    params.schema,
  );
  if (!entity) {
    throw new CliError(
      "NOT_FOUND",
      `No table or view named "${params.name}"${params.schema ? ` in schema "${params.schema}"` : ""}. ` +
        "List the tables or views to see the available names.",
    );
  }
  const tabId = await context.state.rendererClient.request(
    "coreTabs/openTableStructureTab",
    { name: entity.name, schema: entity.schema, entityType: entity.entityType },
  );
  return { tabId };
}
