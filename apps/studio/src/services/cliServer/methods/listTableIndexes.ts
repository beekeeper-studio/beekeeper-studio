import type { TableParams, IndexesResult } from "@/cli/protocol";
import { z } from "zod";
import { schemaProp, tableProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";

export async function listTableIndexes(
  params: TableParams,
  context: CliRequestContext,
): Promise<IndexesResult> {
  const schema = params.schema ?? context.state.defaultSchema;
  const indexes = await context.state.connection.listTableIndexes(
    params.name,
    schema,
  );
  return { indexes };
}

export const listTableIndexesParamsSchema = z.object({
  token: tokenProp,
  name: tableProp,
  schema: schemaProp.optional(),
});
