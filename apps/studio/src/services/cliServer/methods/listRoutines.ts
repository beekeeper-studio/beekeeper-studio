import type { RoutinesParams, RoutinesResult } from "@beekeeperstudio/rpc";
import type { CliRequestContext } from "../types";

import {
  simpleMcpTool,
  READ_ONLY,
  connectionProperty,
  schemaProperty,
} from "../mcp/toolShared";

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

export const listRoutinesTool = simpleMcpTool({
  name: "list_routines",
  title: "List routines",
  description: "List the functions and procedures in the database.",
  inputSchema: {
    type: "object",
    properties: { connection: connectionProperty, schema: schemaProperty },
    required: [],
    additionalProperties: false,
  },
  annotations: { ...READ_ONLY, title: "List routines" },
  handle: listRoutines,
});
