import { state } from "@/handlers/handlerState";
import { context } from "@/handlers/handlerContext";
import type { ApprovedClientSnapshot } from "@/services/cliServer/types";

export interface ICliServerHandlers {
  "cliServer/approvedClients": (args: { sId: string; }) => Promise<ApprovedClientSnapshot[]>;
  "cliServer/revokeClient": (args: { sId: string; token: string; }) => Promise<void>;
  "cliServer/logFilePath": (args: { sId: string; }) => Promise<string>;
}

export const CliServerHandlers: ICliServerHandlers = {
  "cliServer/approvedClients": async function ({ sId }) {
    return state(sId).cliClients;
  },
  "cliServer/revokeClient": async function ({ token }) {
    context.cliServer.revokeClient(token);
  },
  "cliServer/logFilePath": async function () {
    return context.cliLogFilePath;
  },
};

