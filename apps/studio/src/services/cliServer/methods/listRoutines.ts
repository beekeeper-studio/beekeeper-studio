import type { RoutinesParams, RoutinesResult } from "@beekeeperstudio/client";
import type { CliRequestContext } from "../types";

export async function listRoutines(
  params: RoutinesParams,
  context: CliRequestContext,
): Promise<RoutinesResult> {
  const routines = await context.state.connection.listRoutines({
    schema: params.schema ?? null,
  });
  return {
    routines: routines.map((r) => ({
      schema: r.schema || undefined,
      name: r.name,
      entityType: "routine" as const,
      routineType: r.type,
      returnType: r.returnType,
    })),
  };
}
