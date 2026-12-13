import type {
  CliActivityEnded,
  CliActivityStarted,
} from "@/services/cliServer/auditLog";
import type { ApprovedClientSnapshot } from "@/services/cliServer/types";
import type { RequestContext } from "@beekeeperstudio/rpc";
import type {
  Access,
  TabType,
  TableFilterInput,
  RunQueryTabResult,
  SelectedResult,
} from "@beekeeperstudio/client";
import type {
  ActionAnswer,
  ActionRequest,
  ApprovalRequester,
} from "@beekeeperstudio/client";

import type { TransportOpenTab } from "@/common/transport/TransportOpenTab";

/** What the renderer is asked to open. */
export interface OpenTabParams {
  tab: TabType;
  sql?: string;
}

export interface SwitchTabParams {
  tabId: number;
}

export interface TabIdParams {
  tabId: number;
}

export interface OpenTableTabParams {
  name: string;
  schema?: string;
  entityType: string;
  filters?: TableFilterInput;
}

export interface OpenTableStructureTabParams {
  name: string;
  schema?: string;
  entityType: string;
}

export interface OpenSavedQueryTabParams {
  id: number;
  title: string;
}

export interface UpdateTabParams {
  tabId: number;
  sql: string;
}

export interface RunQueryTabParams {
  tabId: number;
  /** The SQL that was checked against the client's permissions; exactly this runs. */
  sql: string;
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
  "coreTabs/listTabs": (
    params: Record<string, never>,
    context: RequestContext,
  ) => Promise<TransportOpenTab[]>;
  "coreTabs/openTableTab": (
    params: OpenTableTabParams,
    context: RequestContext,
  ) => Promise<number>;
  "coreTabs/openTableStructureTab": (
    params: OpenTableStructureTabParams,
    context: RequestContext,
  ) => Promise<number>;
  "coreTabs/openSavedQueryTab": (
    params: OpenSavedQueryTabParams,
    context: RequestContext,
  ) => Promise<number>;
  "coreTabs/updateTab": (
    params: UpdateTabParams,
    context: RequestContext,
  ) => Promise<void>;
  /** Handled by the query editor of the tab. */
  "tabQueryEditor/runAll": (
    params: RunQueryTabParams,
    context: RequestContext,
  ) => Promise<Omit<RunQueryTabResult, "tabId" | "editedSql">>;
  /** Handled by the query editor of the tab. */
  "tabQueryEditor/getSelectedResult": (
    params: TabIdParams,
    context: RequestContext,
  ) => Promise<Omit<SelectedResult, "tabId">>;
  "coreTabs/closeTab": (
    params: TabIdParams,
    context: RequestContext,
  ) => Promise<boolean>;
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
