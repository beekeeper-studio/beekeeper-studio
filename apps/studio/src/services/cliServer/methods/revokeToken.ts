import type { RevokeTokenParams } from "@beekeeperstudio/client";
import { z } from "zod";
import type { McpTool } from "@beekeeperstudio/rpc";
import { connectionProp, tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";

export const revokeTokenParamsSchema = z.object({
  token: tokenProp,
});

export const revokeTokenTool: McpTool = {
  name: "revoke_access",
  title: "Revoke access",
  description:
    "Give up this client's access to a connection. Later calls on it fail until request_access asks the user again.",
  inputSchema: z.object({
    connection: connectionProp.optional(),
  }),
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    openWorldHint: false,
    title: "Revoke access",
  },
};

export async function revokeToken(
  _params: RevokeTokenParams,
  context: CliRequestContext,
): Promise<void> {
  context.state.revokeCliClient(context.client.token);
}
