import type { TableParams, TriggersResult } from "@/cli/protocol";
import { z } from "zod";
import { schemaProp, tableProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";

export async function listTableTriggers(
  params: TableParams,
  context: CliRequestContext,
): Promise<TriggersResult> {
  const schema = params.schema ?? context.state.defaultSchema;
  const triggers = await context.state.connection.listTableTriggers(
    params.name,
    schema,
  );
  return { triggers };
}

export const listTableTriggersParamsSchema = z.object({
  token: tokenProp,
  name: tableProp,
  schema: schemaProp.optional(),
});
