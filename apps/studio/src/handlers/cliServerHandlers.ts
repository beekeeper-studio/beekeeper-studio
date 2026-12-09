import { state } from "@/handlers/handlerState";
import { context } from "@/handlers/handlerContext";
import type { ApprovedClientSnapshot } from "@/services/cliServer/types";

export interface ICliServerHandlers {
  "cliServer/approvedClients": (args: { sId: string; }) => Promise<ApprovedClientSnapshot[]>;
  "cliServer/revokeClient": (args: { sId: string; token: string; }) => Promise<void>;
}

export const CliServerHandlers: ICliServerHandlers = {
  "cliServer/approvedClients": async function ({ sId }) {
    return state(sId).approvedCliClients;
  },
  "cliServer/revokeClient": async function ({ token }) {
    await context.cliServer.revokeToken({ token });
  },
};

