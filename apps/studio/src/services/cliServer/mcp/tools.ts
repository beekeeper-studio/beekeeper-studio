import type { McpTool } from "./toolShared";
import { listOpenConnectionsTool } from "../methods/listOpenConnections";
import { requestAccessTool } from "../methods/requestAccess";
import { listSchemasTool } from "../methods/listSchemas";
import { listTablesTool } from "../methods/listTables";
import { listViewsTool } from "../methods/listViews";
import { listMaterializedViewsTool } from "../methods/listMaterializedViews";
import { listRoutinesTool } from "../methods/listRoutines";
import { listTableColumnsTool } from "../methods/listTableColumns";
import { getTableKeysTool } from "../methods/getTableKeys";
import { listTableIndexesTool } from "../methods/listTableIndexes";
import { listTableTriggersTool } from "../methods/listTableTriggers";
import { executeQueryTool } from "../methods/executeQuery";
import { openTabTool } from "../methods/openTab";
import { switchTabTool } from "../methods/switchTab";
import { listSavedQueriesTool } from "../methods/listSavedQueries";
import { getSavedQueryTool } from "../methods/getSavedQuery";
import { createSavedQueryTool } from "../methods/createSavedQuery";
import { updateSavedQueryTool } from "../methods/updateSavedQuery";

export type { McpTool } from "./toolShared";

/** The MCP tools, one per CLI method a client can be approved for. */
export const MCP_TOOLS: McpTool[] = [
  listOpenConnectionsTool,
  requestAccessTool,
  listSchemasTool,
  listTablesTool,
  listViewsTool,
  listMaterializedViewsTool,
  listRoutinesTool,
  listTableColumnsTool,
  getTableKeysTool,
  listTableIndexesTool,
  listTableTriggersTool,
  executeQueryTool,
  openTabTool,
  switchTabTool,
  listSavedQueriesTool,
  getSavedQueryTool,
  createSavedQueryTool,
  updateSavedQueryTool,
];

/** The tools by name, for tools/call. */
export const MCP_TOOLS_BY_NAME: Map<string, McpTool> = new Map(
  MCP_TOOLS.map((tool) => [tool.name, tool]),
);
