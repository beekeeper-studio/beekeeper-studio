import type { McpTool } from "@beekeeperstudio/rpc";
import type { MethodName } from "@beekeeperstudio/client";
import { closeTabTool } from "@/services/cliServer/methods/closeTab";
import { deleteSavedQueryTool } from "@/services/cliServer/methods/deleteSavedQuery";
import { getSavedQueryTool } from "@/services/cliServer/methods/getSavedQuery";
import { getTabTool } from "@/services/cliServer/methods/getTab";
import { getTableKeysTool } from "@/services/cliServer/methods/getTableKeys";
import { listTableColumnsTool } from "@/services/cliServer/methods/listTableColumns";
import { listTableIndexesTool } from "@/services/cliServer/methods/listTableIndexes";
import { listTableTriggersTool } from "@/services/cliServer/methods/listTableTriggers";
import { listTabsTool } from "@/services/cliServer/methods/listTabs";
import { openSavedQueryTabTool } from "@/services/cliServer/methods/openSavedQueryTab";
import { openTableStructureTabTool } from "@/services/cliServer/methods/openTableStructureTab";
import { openTableTabTool } from "@/services/cliServer/methods/openTableTab";
import { updateTabTool } from "@/services/cliServer/methods/updateTab";
import { getQueryTabResultTool } from "@/services/cliServer/methods/getQueryTabResult";
import { getTableTabDataTool } from "@/services/cliServer/methods/getTableTabData";
import { runQueryTabTool } from "@/services/cliServer/methods/runQueryTab";
import { createSavedQueryTool } from "@/services/cliServer/methods/createSavedQuery";
import { listSavedQueriesTool } from "@/services/cliServer/methods/listSavedQueries";
import { updateSavedQueryTool } from "@/services/cliServer/methods/updateSavedQuery";
import { listOpenConnectionsTool } from "@/services/cliServer/methods/listOpenConnections";
import { listSchemasTool } from "@/services/cliServer/methods/listSchemas";
import { listTablesTool } from "@/services/cliServer/methods/listTables";
import { listViewsTool } from "@/services/cliServer/methods/listViews";
import { listMaterializedViewsTool } from "@/services/cliServer/methods/listMaterializedViews";
import { listRoutinesTool } from "@/services/cliServer/methods/listRoutines";
import { openTabTool } from "@/services/cliServer/methods/openTab";
import { switchTabTool } from "@/services/cliServer/methods/switchTab";
import { requestAccessTool } from "@/services/cliServer/methods/requestAccess";
import { revokeTokenTool } from "@/services/cliServer/methods/revokeToken";
import { executeQueryTool } from "@/services/cliServer/methods/executeQuery";

export const tools = {
  listOpenConnections: listOpenConnectionsTool,
  listSchemas: listSchemasTool,
  listTables: listTablesTool,
  listViews: listViewsTool,
  listMaterializedViews: listMaterializedViewsTool,
  listRoutines: listRoutinesTool,
  listTableColumns: listTableColumnsTool,
  getTableKeys: getTableKeysTool,
  listTableIndexes: listTableIndexesTool,
  listTableTriggers: listTableTriggersTool,
  executeQuery: executeQueryTool,
  openTab: openTabTool,
  switchTab: switchTabTool,
  listTabs: listTabsTool,
  getTab: getTabTool,
  openTableTab: openTableTabTool,
  openTableStructureTab: openTableStructureTabTool,
  openSavedQueryTab: openSavedQueryTabTool,
  updateTab: updateTabTool,
  runQueryTab: runQueryTabTool,
  closeTab: closeTabTool,
  getQueryTabResult: getQueryTabResultTool,
  getTableTabData: getTableTabDataTool,
  listSavedQueries: listSavedQueriesTool,
  getSavedQuery: getSavedQueryTool,
  createSavedQuery: createSavedQueryTool,
  updateSavedQuery: updateSavedQueryTool,
  deleteSavedQuery: deleteSavedQueryTool,
  requestAccess: requestAccessTool,
  revokeToken: revokeTokenTool,
} satisfies { [K in MethodName]?: McpTool };
