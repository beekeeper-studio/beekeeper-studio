import type {
  ConnectionsParams,
  ConnectionsResult,
} from "@/cli/protocol";
import { z } from "zod";
import type { CliRequestContext } from "../types";
import { connectionDisplayName } from "../helpers";
import { z } from "zod";
import type { McpTool } from "@beekeeperstudio/rpc";
import {
  READ_ONLY,
} from "../mcp/toolShared";

export const listOpenConnectionsParamsSchema = z.object({});

export async function listOpenConnections(
  _params: ConnectionsParams,
  context: CliRequestContext,
): Promise<ConnectionsResult> {
  return {
    connections: context.connectedStates.map((state) => {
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
    "List the database connections open in Beekeeper Studio. Needs no approval.",
  inputSchema: z.strictObject({}),
  annotations: { ...READ_ONLY, title: "List open connections" },
};
