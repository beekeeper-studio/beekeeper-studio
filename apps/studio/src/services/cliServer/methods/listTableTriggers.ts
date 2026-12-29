import type { TableParams, TriggersResult } from "@beekeeperstudio/client";
import { z } from "zod";
import { schemaProp, tableProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";
import { findTable } from "../helpers";

export async function listTableTriggers(
  params: TableParams,
  context: CliRequestContext,
): Promise<TriggersResult> {
  const table = await findTable(params, context);
  if (table.entityType !== "table") {
    return { ...table, triggers: [] };
  }
  const triggers = await context.state.connection.listTableTriggers(
    table.name,
    table.schema,
  );
  return { ...table, triggers };
}

export const listTableTriggersParamsSchema = z.object({
  token: tokenProp,
  name: tableProp,
  schema: schemaProp.optional(),
});
