import type {
  ConnectionsParams,
  ConnectionsResult,
} from "@beekeeperstudio/client";
import { z } from "zod";
import { getConnectedStates } from "@/handlers/handlerState";
import type { CliRequestContext } from "../types";
import { connectionDisplayName } from "../helpers";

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

export const listOpenConnectionsParamsSchema = z.object({});
