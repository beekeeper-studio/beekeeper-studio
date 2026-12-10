import type {
  ConnectionsParams,
  ConnectionsResult,
} from "@beekeeperstudio/rpc";
import { getConnectedStates } from "@/handlers/handlerState";
import type { CliRequestContext } from "../types";
import { connectionDisplayName } from "../helpers";

import { type McpTool, READ_ONLY } from "../mcp/toolShared";
import { formatConnections } from "../mcp/format";

export async function listOpenConnections(
  _params: ConnectionsParams,
  _context: CliRequestContext,
): Promise<ConnectionsResult> {
  const connectedStates = getConnectedStates();
  return {
    connections: connectedStates.map((state) => {
      const connectionType =
        state.usedConfig?.connectionType ||
        state.connection?.connectionType ||
        null;
      // For a file based database this is a path on the user's machine.
      const defaultDatabase = state.dialectData?.localFile
        ? undefined
        : state.usedConfig?.defaultDatabase || state.database || undefined;
      return {
        id: state.id,
        name: connectionDisplayName(state),
        connectionType,
        defaultDatabase,
        readOnlyMode: !!state.usedConfig?.readOnlyMode,
      };
    }),
  };
}

export const listOpenConnectionsTool: McpTool = {
  name: "list_open_connections",
  title: "List open connections",
  description:
    "List the database connections open in Beekeeper Studio, and whether this client has access to each. Needs no approval.",
  inputSchema: {
    type: "object",
    properties: {},
    required: [],
    additionalProperties: false,
  },
  annotations: { ...READ_ONLY, title: "List open connections" },
  async run(session, _args, context) {
    return formatConnections(await session.connections(context.signal));
  },
};
