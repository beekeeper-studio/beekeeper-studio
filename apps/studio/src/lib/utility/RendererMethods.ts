import type {
  CliActivityEnded,
  CliActivityStarted,
} from "@/services/cliServer/auditLog";
import type { CliClientSnapshot } from "@/services/cliServer/types";
import type { RequestContext } from "@beekeeperstudio/rpc";
import type { TransportFavoriteQuery } from "@/common/transport";
import type {
  Access,
  OpenableTabType,
  TableFilterInput,
  QueryTabResult,
  TableTabData,
} from "@/cli/protocol";
import type {
  ActionAnswer,
  ActionRequest,
  ApprovalRequester,
} from "@/cli/protocol";

import type { TransportFavoriteQuery } from "@/common/transport";
import type { TransportOpenTab } from "@/common/transport/TransportOpenTab";

/** What the renderer is asked to open. */
export interface OpenTabParams {
  tab: OpenableTabType;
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

export interface GetResultParams {
  tabId: number;
  selected: boolean;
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
  "tabs/list": (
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
  "tabs/exists": (
    params: TabIdParams,
    context: RequestContext,
  ) => Promise<boolean>;
  "tabs/update": (
    params: UpdateTabParams,
    context: RequestContext,
  ) => Promise<void>;
  "tabQueryEditor/{tabId}/getResult": (
    params: GetResultParams,
    context: RequestContext,
  ) => Promise<Omit<QueryTabResult, "tabId">>;
  "tableTable/{tabId}/getData": (
    params: GetResultParams,
    context: RequestContext,
  ) => Promise<Omit<TableTabData, "tabId">>;
  "coreTabs/closeTab": (
    params: TabIdParams,
    context: RequestContext,
  ) => Promise<boolean>;
  "appdb/query/saved": (
    params: { obj: TransportFavoriteQuery },
    context: RequestContext,
  ) => Promise<void>;
  "appdb/query/removed": (
    params: { obj: TransportFavoriteQuery },
    context: RequestContext,
  ) => Promise<void>;
  "cli/requestAccess": (
    params: ApprovalRequester,
    context: RequestContext,
  ) => Promise<Access>;
  "cli/confirmQuery": (
    params: ActionRequest,
    context: RequestContext,
  ) => Promise<ActionAnswer>;
  "cli/activityStarted": (entry: CliActivityStarted) => void;
  "cli/activityEnded": (entry: CliActivityEnded) => void;
  "cli/clientsChanged": (clients: CliClientSnapshot[]) => void;
}
