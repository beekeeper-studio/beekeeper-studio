import type { RoutinesParams, RoutinesResult } from "@/cli/protocol";
import { z } from "zod";
import { schemaProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";

export const listRoutinesParamsSchema = z.object({
  token: tokenProp,
  schema: schemaProp.optional(),
});

export async function listRoutines(
  params: RoutinesParams,
  context: CliRequestContext,
): Promise<RoutinesResult> {
  const routines = await context.state.connection.listRoutines({
    schema: params.schema ?? null,
  });
  return { routines };
}
