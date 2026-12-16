import { context } from "@/handlers/handlerContext";
import { state } from "@/handlers/handlerState";

export interface ICliServerHandlers {
  "cliServer/revokeClient": (args: { sId: string; token: string; }) => Promise<void>;
  "cliServer/logFilePath": (args: { sId: string; }) => Promise<string>;
}

export const CliServerHandlers: ICliServerHandlers = {
  "cliServer/revokeClient": async function ({ sId, token }) {
    state(sId).revokeCliClient(token);
  },
  "cliServer/logFilePath": async function () {
    return context.cliLogFilePath;
  },
};

