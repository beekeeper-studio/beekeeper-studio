import {
  CliError,
  QUERY_ACCESS_EXECUTION_TYPES,
  WRITE_EXECUTION_TYPES,
  type Access,
  type ApprovalRequester,
  type OpenConnection,
  type RequestAccessParams,
  type RequestAccessResult,
} from "@beekeeperstudio/client";
import _ from "lodash";
import { z } from "zod";
import type { McpTool } from "@beekeeperstudio/rpc";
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
    "The executeQuery keys say which statements execute_query and " +
      "run_query_tab may run. They can also be always-ask, which waits for " +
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

  const pickOne =
    "Pass `connection` with the id of one of these open connections:\n" +
    all
      .map(
        (c) =>
          `  - ${c.name} [${c.connectionType}] id=${c.id}${c.readOnlyMode ? " (read only)" : ""}`,
      )
      .join("\n");

  if (all.length === 0) {
    throw new CliError(
      "NO_OPEN_CONNECTIONS",
      "No database connection is open in Beekeeper Studio.",
      {
        hint:
          "Connect to a database in the Beekeeper Studio app, " +
          "then run the command again.",
        mcpHint:
          "Ask the user to connect to a database in Beekeeper Studio, " +
          "then call the tool again.",
      },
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
        `No open connection is named "${params.connection}".`,
        {
          hint:
            "Pass --connection with the exact name or id " +
            "of one of the open connections below.",
          mcpHint: pickOne,
          details,
        },
      );
    }

    if (matches.length > 1) {
      throw new CliError(
        "AMBIGUOUS_CONNECTION",
        `${matches.length} open connections are named "${params.connection}".`,
        {
          hint: "Pass --connection with the id of one of the open connections below.",
          mcpHint: pickOne,
          details,
        },
      );
    }

    selected = matches[0];
  } else if (all.length === 1) {
    selected = all[0];
  } else {
    throw new CliError(
      "AMBIGUOUS_CONNECTION",
      `${all.length} connections are open.`,
      {
        hint:
          "Pass --connection with the name or id " +
          "of one of the open connections below.",
        mcpHint: pickOne,
        details,
      },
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
      `${pending.name} is already waiting for approval on "${selected.name}".`,
      {
        hint: "Run `bks request-access` again once that request is answered.",
        mcpHint: "Call the tool again once that request is answered.",
      },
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
      `Approval for "${selected.name}" was denied for ${clientName}.`,
      {
        hint: "Run `bks request-access` again to ask again.",
        mcpHint:
          "Don't ask again unless the user wants to. Then call `request_access`.",
      },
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
