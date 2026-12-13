import { z } from "zod";
import type { McpTool } from "@beekeeperstudio/rpc";
import {
  READ_ONLY,
  connectionProperty,
} from "./toolShared";

export const requestAccessTool: McpTool = {
  name: "request_access",
  title: "Request access",
  description:
    "Ask the user to approve access to a connection. Other tools need this first. After the user denied or revoked access, only ask again if they want to.",
  inputSchema: z.strictObject({
    connection: z
      .string()
      .describe(
        "Id of an open connection, from list_open_connections. Can be left out when only one connection is open.",
      )
      .optional(),
  }),
  annotations: {
    ...READ_ONLY,
    idempotentHint: true,
    title: "Request access",
  },
};

export const revokeAccessTool: McpTool = {
  name: "revoke_access",
  title: "Revoke access",
  description:
    "Give up this client's access to a connection. Later calls on it fail until request_access asks the user again.",
  inputSchema: z.strictObject({
    connection: connectionProperty,
  }),
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    openWorldHint: false,
    title: "Revoke access",
  },
};
