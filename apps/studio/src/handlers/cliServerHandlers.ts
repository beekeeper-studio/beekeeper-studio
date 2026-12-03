import { state } from "@/handlers/handlerState";
import { context } from "@/handlers/handlerContext";
import type { Access } from "@beekeeperstudio/rpc";
import BksConfig from "@/common/bksConfig";
import { randomUUID } from "crypto";
import type { RequestApprovalResult } from "@beekeeperstudio/rpc";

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
  "cliServer/testRequestApproval": (args: { sId: string; }) => Promise<RequestApprovalResult>;
  "cliServer/testClearPendingApproval": (args: { sId: string; }) => Promise<void>;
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
  // Test panel: runs a real approval request as a new client
  "cliServer/testRequestApproval": async function ({ sId }) {
    return await context.cliServer.call(
      randomUUID(),
      "requestApproval",
      { clientName: "Claude Code", connection: sId },
      randomUUID(),
    );
  },
  // Test panel: unblocks a request left hanging after the UI reloaded
  "cliServer/testClearPendingApproval": async function ({ sId }) {
    state(sId).pendingCliClient = null;
    context.cliServer.cancelAll("Pending approval was cleared.");
  },
};
