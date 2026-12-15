import type { RoutinesParams, RoutinesResult } from "@beekeeperstudio/client";
import type { McpTool } from "@beekeeperstudio/rpc";
import { z } from "zod";
import { connectionProp, tokenProp, schemaProp } from "@/cli/params";
import type { CliRequestContext } from "../types";

export const listRoutinesParamsSchema = z.object({
  token: tokenProp,
  schema: schemaProp.optional(),
});

export const listRoutinesTool: McpTool = {
  name: "list_routines",
  title: "List routines",
  description: "List the functions and procedures in the database.",
  inputSchema: listRoutinesParamsSchema
    .omit({ token: true })
    .safeExtend({ connection: connectionProp.optional() }),
  annotations: {
    readOnlyHint: true,
    openWorldHint: false,
    title: "List routines",
  },
};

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
