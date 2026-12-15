import { z } from "zod";
import type { McpTool } from "@beekeeperstudio/rpc";
import { connectionProp } from "@/cli/params";

export const requestAccessParamsSchema = z.object({
  connection: connectionProp.optional(),
  clientName: z.string().optional(),
});

export const requestAccessTool: McpTool = {
  name: "request_access",
  title: "Request access",
  description: [
    "Ask the user to approve access to a connection. Other tools need this first.",
    "Returns what the user allowed: the preset, the tools this client may call, and the statement types it may run with execute_query and run_query_tab (LISTING: SELECT, SHOW. INFORMATION: EXPLAIN, DESCRIBE. MODIFICATION: INSERT, UPDATE, DELETE, DDL. ANON_BLOCK: DO, BEGIN ... END. UNKNOWN: the rest). Types under alwaysAsk wait for the user to confirm each run.",
    "After the user denied or revoked access, only ask again if they want to.",
  ].join(" "),
  inputSchema: z.object({
    connection: z
      .string()
      .describe(
        "Id of an open connection, from list_open_connections. Can be left out when only one connection is open.",
      )
      .optional(),
  }),
  annotations: {
    readOnlyHint: true,
    openWorldHint: false,
    idempotentHint: true,
    title: "Request access",
  },
};
