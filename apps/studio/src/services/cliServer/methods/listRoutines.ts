import type { RoutinesParams, RoutinesResult } from "@/cli/protocol";
import { z } from "zod";
import { schemaProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";
import { z } from "zod";
import type { McpTool } from "@beekeeperstudio/rpc";
import { connectionProp, schemaProp } from "../mcpHelpers";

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

export const listRoutinesTool: McpTool = {
  name: "list_routines",
  title: "List routines",
  description: "List the functions and procedures in the database.",
  inputSchema: z.strictObject({
    connection: connectionProp,
    schema: schemaProp,
  }),
  annotations: {
    readOnlyHint: true,
    openWorldHint: false,
    title: "List routines",
  },
};
