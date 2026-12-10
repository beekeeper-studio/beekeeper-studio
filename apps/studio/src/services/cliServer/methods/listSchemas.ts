import type { SchemasParams, SchemasResult } from "@beekeeperstudio/rpc";
import type { CliRequestContext } from "../types";

export async function listSchemas(
  _params: SchemasParams,
  context: CliRequestContext,
): Promise<SchemasResult> {
  const schemas = await context.state.connection.listSchemas();
  return { schemas: schemas || [] };
}
