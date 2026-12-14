import { z } from "zod";
import type { McpTool } from "@beekeeperstudio/rpc";
import { connectionProp } from "../mcpHelpers";

export const revokeAccessTool: McpTool = {
  name: "revoke_access",
  title: "Revoke access",
  description:
    "Give up this client's access to a connection. Later calls on it fail until request_access asks the user again.",
  inputSchema: z.strictObject({
    connection: connectionProp,
  }),
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    openWorldHint: false,
    title: "Revoke access",
  },
};
