import { context } from "@/handlers/handlerContext";

export interface ICliServerHandlers {
  "cliServer/revokeClient": (args: { sId: string; token: string; }) => Promise<void>;
  "cliServer/logFilePath": (args: { sId: string; }) => Promise<string>;
}

export const CliServerHandlers: ICliServerHandlers = {
  "cliServer/revokeClient": async function ({ token }) {
    context.cliServer.revokeClient(token);
  },
  "cliServer/logFilePath": async function () {
    return context.cliLogFilePath;
  },
};

