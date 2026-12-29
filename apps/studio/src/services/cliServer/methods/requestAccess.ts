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
import type { McpTool } from "@/lib/rpc";
import { connectionProp } from "@/cli/params";
import { hashToken } from "../auditLog";
import type { CliClientSnapshot, CliRequestContext } from "../types";
import { listOpenConnections } from "./listOpenConnections";

export const requestAccessParamsSchema = z.object({
  connection: connectionProp.optional(),
  clientName: z.string().optional(),
});

export const requestAccessTool: McpTool = {
  name: "request_access",
  title: "Request access",
  description: [
    "Ask the user to approve access to a connection. Other tools need this first.",
    "After the user denied or revoked access, only ask again if they want to.",
    "",
    "Returns allow or deny for each tool, e.g. listTables for list_tables.",
    "",
    "The executeQuery keys say which statements execute_query may run. " +
      "They can also be always-ask, which waits for " +
      "the user to confirm each run:",
    "- executeQueryListing: SELECT, SHOW",
    "- executeQueryInformation: EXPLAIN, DESCRIBE",
    "- executeQueryModification: INSERT, UPDATE, DELETE, DDL",
    "- executeQueryAnonBlock: DO, BEGIN ... END",
    "- executeQueryUnknown: anything else",
  ].join("\n"),
  inputSchema: z.object({
    connection: z
      .string()
      .describe(
        "Id of an open connection, from list_open_connections. " +
          "Can be left out when only one connection is open.",
      )
      .optional(),
  }),
  annotations: {
    readOnlyHint: true,
    openWorldHint: false,
    idempotentHint: true,
    title: "Request access",
  },
};

/**
 * Makes a token for the client once the user approves it on a connection, and
 * reports the approved access. An MCP client gets the access without a token.
 */
export async function requestAccess(
  params: RequestAccessParams,
  context: CliRequestContext,
): Promise<RequestAccessResult | Access> {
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
        (!context.mcp && item.name.toLowerCase() === needle),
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

  if (context.mcp) {
    context.client = connectionState.findMcpClient(context.mcp.id);

    if (context.client) {
      return context.client.access;
    }
  }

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
    (context.mcp?.name ?? params.clientName ?? "").trim().slice(0, 100) ||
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
        "Only request access again if the user wants to.",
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

  connectionState.cliClients.push(
    context.mcp ? { ...client, mcpId: context.mcp.id } : client,
  );

  context.client = client;

  connectionState.rendererClient?.notify(
    "cli/setClients",
    connectionState.cliClients,
  );

  // An MCP client is recognized by its socket and must not see the token.
  if (context.mcp) {
    return access;
  }

  return { token, ...access };
}
