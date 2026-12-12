import type {
  CliActivityEnded,
  CliActivityStarted,
} from "@/services/cliServer/auditLog";
import type { ApprovedClientSnapshot } from "@/services/cliServer/types";
import type { RequestContext } from "@beekeeperstudio/rpc";
import type { Access, TabType } from "@beekeeperstudio/client";
import type {
  ActionAnswer,
  ActionRequest,
  ApprovalRequester,
} from "@beekeeperstudio/client";

/** What the renderer is asked to open. */
export interface OpenTabParams {
  tab: TabType;
  sql?: string;
}

export interface SwitchTabParams {
  tabId: number;
}

/** Methods a renderer registers on UtilityConnection, for the utility process to call. */
export interface RendererMethods {
  "coreTabs/openTab": (
    params: OpenTabParams,
    context: RequestContext,
  ) => Promise<number>;
  "coreTabs/switchTab": (
    params: SwitchTabParams,
    context: RequestContext,
  ) => Promise<void>;
  "cli/requestAccess": (
    params: ApprovalRequester,
    context: RequestContext,
  ) => Promise<Access>;
  "cli/confirmAction": (
    params: ActionRequest,
    context: RequestContext,
  ) => Promise<ActionAnswer>;
  "cli/activityStarted": (entry: CliActivityStarted) => void;
  "cli/activityEnded": (entry: CliActivityEnded) => void;
  "cli/clientsChanged": (clients: ApprovedClientSnapshot[]) => void;
}
