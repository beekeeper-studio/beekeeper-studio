import type { Access, RequestContext, TabType } from "@beekeeperstudio/rpc";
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
    context: RequestContext,
  ) => Promise<number>;
  "cli/switchTab": (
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
}
