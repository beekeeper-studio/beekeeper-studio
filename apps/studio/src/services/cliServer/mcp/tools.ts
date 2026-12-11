import { z } from "zod";
import { type McpTool, READ_ONLY, connectionProperty } from "./toolShared";
import { listOpenConnectionsTool } from "../methods/listOpenConnections";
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

const requestAccessTool: McpTool = {
  method: "requestAccess",
  name: "request_access",
  title: "Request access",
  description:
    "Ask the user to approve access to a connection. Other tools need this first. After the user denied or revoked access, only ask again if they want to.",
  inputSchema: z.strictObject({
    connection: z
      .string()
      .describe(
        "Id of an open connection, from list_open_connections. Can be left out when only one connection is open.",
      )
      .optional(),
  }),
  annotations: {
    ...READ_ONLY,
    idempotentHint: true,
    title: "Request access",
  },
};

const revokeAccessTool: McpTool = {
  method: "revokeToken",
  name: "revoke_access",
  title: "Revoke access",
  description:
    "Give up this client's access to a connection. Later calls on it fail until request_access asks the user again.",
  inputSchema: z.strictObject({
    connection: connectionProperty,
  }),
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    openWorldHint: false,
    title: "Revoke access",
  },
};

export const tools: McpTool[] = [
  listOpenConnectionsTool,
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
  requestAccessTool,
  revokeAccessTool,
];
