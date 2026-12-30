import {
  CliError,
  QUERY_ACCESS_EXECUTION_TYPES,
  WRITE_EXECUTION_TYPES,
  type Access,
  type ApprovalRequester,
  type OpenConnection,
  type RequestAccessParams,
  type RequestAccessResult,
} from "@/cli/protocol";
import _ from "lodash";
import { z } from "zod";
import { hashToken } from "../auditLog";
import type { CliClientSnapshot, CliRequestContext } from "../types";
import { listOpenConnections } from "./listOpenConnections";

export const requestAccessParamsSchema = z.object({
  connection: z.string().optional(),
  clientName: z.string().optional(),
});

/** Makes a token for the client once the user approves it on a connection. */
export async function requestAccess(
  params: RequestAccessParams,
  context: CliRequestContext,
): Promise<RequestAccessResult> {
  const result = await listOpenConnections({}, context);
  const all = result.connections;
  const details = { connections: all };

  if (all.length === 0) {
    throw new CliError(
      "NO_OPEN_CONNECTIONS",
      "No database connection is open in Beekeeper Studio. " +
        "Connect to a database there, then retry.",
    );
  }

  let selected: OpenConnection;
  if (params.connection) {
    const needle = params.connection.trim().toLowerCase();
    const matches = all.filter(
      (item) =>
        item.id === params.connection.trim() ||
        item.name.toLowerCase() === needle,
    );

    if (matches.length === 0) {
      throw new CliError(
        "UNKNOWN_CONNECTION",
        `No open connection is named "${params.connection}". ` +
          "Pass the exact name or id of an open connection.",
        { details },
      );
    }

    if (matches.length > 1) {
      throw new CliError(
        "AMBIGUOUS_CONNECTION",
        `${matches.length} open connections are named "${params.connection}". ` +
          "Pass the id of one of them.",
        { details },
      );
    }

    selected = matches[0];
  } else if (all.length === 1) {
    selected = all[0];
  } else {
    throw new CliError(
      "AMBIGUOUS_CONNECTION",
      `${all.length} connections are open. Pass the name or id of one of them.`,
      { details },
    );
  }

  const connectionState = context.connectedStates.find(
    (item) => item.id === selected.id,
  );

  const pending = context.pendingClients.get(selected.id);
  if (pending) {
    throw new CliError(
      "APPROVAL_PENDING",
      `${pending.name} is already waiting for approval on "${selected.name}". ` +
        "Request access again once that is answered.",
    );
  }

  const token = `bks_${crypto.randomUUID()}`;

  const clientName =
    (params.clientName ?? "").trim().slice(0, 100) ||
    "Unknown client";

  const requester: ApprovalRequester = {
    token,
    clientName,
    connectionName: selected.name,
    readOnlyMode: selected.readOnlyMode,
  };

  context.pendingClients.set(selected.id, { name: clientName });

  let reply: Access | false;
  try {
    reply = await connectionState.rendererClient.request(
      "cli/requestAccess",
      { ...requester },
      { signal: context.signal },
    );
  } catch (error) {
    const code = error.data?.code;
    if (code === "CONNECTION_CLOSED" || code === "APP_CLOSED") {
      throw error;
    }
    reply = false;
  } finally {
    context.pendingClients.delete(selected.id);
  }

  if (!reply) {
    throw new CliError(
      "APPROVAL_DENIED",
      `Approval for "${selected.name}" was denied for ${clientName}. ` +
        "Request access again to ask again.",
    );
  }

  const access: Access = { ...reply };

  _.map(QUERY_ACCESS_EXECUTION_TYPES, (type, key) => {
    if (selected.readOnlyMode && WRITE_EXECUTION_TYPES.includes(type)) {
      access[key] = "deny";
    }
  });

  const client: CliClientSnapshot = {
    id: hashToken(token),
    token,
    name: clientName,
    connectionId: selected.id,
    access,
    approvedAt: Date.now(),
  };

  connectionState.cliClients.push(client);

  context.client = client;

  connectionState.rendererClient?.notify(
    "cli/setClients",
    connectionState.cliClients,
  );

  return { token, ...access };
}
