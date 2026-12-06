import type { Access, CallContext, TabType } from "@beekeeperstudio/rpc";
import type {
  ActionAnswer,
  ActionRequest,
  ApprovalRequester,
} from "@beekeeperstudio/rpc";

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
  "cli/openTab": (
    params: OpenTabParams,
    context: CallContext,
  ) => Promise<number>;
  "cli/switchTab": (
    params: SwitchTabParams,
    context: CallContext,
  ) => Promise<void>;
  "cli/requestApproval": (
    params: ApprovalRequester,
    context: CallContext,
  ) => Promise<Access>;
  "cli/confirmAction": (
    params: ActionRequest,
    context: CallContext,
  ) => Promise<ActionAnswer>;
}
