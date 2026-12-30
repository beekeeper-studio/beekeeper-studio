import type { RevokeTokenParams } from "@/cli/protocol";
import { z } from "zod";
import { tokenProp } from "@/cli/params";
import type { CliRequestContext } from "../types";

export const revokeTokenParamsSchema = z.object({
  token: tokenProp,
});

export async function revokeToken(
  _params: RevokeTokenParams,
  context: CliRequestContext,
): Promise<void> {
  context.state.revokeCliClient(context.client.token);
}
