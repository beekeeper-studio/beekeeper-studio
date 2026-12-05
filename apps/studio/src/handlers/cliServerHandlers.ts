import { state } from "@/handlers/handlerState";
import { context } from "@/handlers/handlerContext";
import type { Access } from "@beekeeperstudio/rpc";
import BksConfig from "@/common/bksConfig";

export interface ApprovedClientSnapshot {
  id: string;
  name: string;
  access: Access;
  approvedAt: number;
}

export interface ICliServerHandlers {
  "cliServer/approvedClients": (args: { sId: string; }) => Promise<ApprovedClientSnapshot[]>;
  "cliServer/revokeClient": (args: { sId: string; id: string; }) => Promise<void>;
  "cliServer/applyConfig": (args: { sId: string; }) => Promise<void>;
}

export const CliServerHandlers: ICliServerHandlers = {
  "cliServer/approvedClients": async function ({ sId }) {
    const grants = state(sId)?.cliClients;
    if (!grants) {
      return [];
    }
    return Array.from(grants.values());
  },
  "cliServer/revokeClient": async function ({ id }) {
    context.utilityApi.revokeClient(id);
  },
  "cliServer/applyConfig": async function () {
    if (BksConfig.cliSystem.disabled) {
      await context.cliSocket.stop();
    } else {
      await context.cliSocket.start();
    }
  },
};
