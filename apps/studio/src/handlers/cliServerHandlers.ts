import { state } from "@/handlers/handlerState";
import { context } from "@/handlers/handlerContext";
import type { Access } from "@beekeeperstudio/rpc";

export interface AuthorizedClientSnapshot {
  id: string;
  name: string;
  access: Access;
  authorizedAt: number;
}

export interface ICliServerHandlers {
  "cliServer/authorizedClients": (args: { sId: string; }) => Promise<AuthorizedClientSnapshot[]>;
  "cliServer/revokeClient": (args: { sId: string; id: string; }) => Promise<void>;
}

export const CliServerHandlers: ICliServerHandlers = {
  "cliServer/authorizedClients": async function ({ sId }) {
    const grants = state(sId)?.cliClients;
    if (!grants) {
      return [];
    }
    return Array.from(grants.values());
  },
  "cliServer/revokeClient": async function ({ id }) {
    context.utilityApi.revokeClient(id);
  },
};
