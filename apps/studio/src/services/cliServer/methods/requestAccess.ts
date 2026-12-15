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
  description:
    "Ask the user to approve access to a connection. Other tools need this first. After the user denied or revoked access, only ask again if they want to.",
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
