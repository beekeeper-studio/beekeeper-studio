import type net from "net";
import {
  QUERY_ACCESS_EXECUTION_TYPES,
  CliError,
  WRITE_EXECUTION_TYPES,
  type Access,
  isErrorResponse,
  type MethodName,
  type ApprovalRequester,
  type OpenConnection,
  type RequestAccessParams,
  type RequestAccessResult,
  type RevokeTokenParams,
} from "@beekeeperstudio/rpc";
import { JSONRPC, type JSONRPCResponse } from "json-rpc-2.0";
import globals from "@/common/globals";
import icon from "../../../public/icons/png/64x64.png?inline";
import { getConnectedStates, state } from "@/handlers/handlerState";
import _ from "lodash";
import type { AccessKey, CliRequestContext } from "./types";
import {
  listOpenConnections,
  listOpenConnectionsTool,
} from "./methods/listOpenConnections";
import { listSchemas, listSchemasTool } from "./methods/listSchemas";
import { listTables, listTablesTool } from "./methods/listTables";
import { listViews, listViewsTool } from "./methods/listViews";
import {
  listMaterializedViews,
  listMaterializedViewsTool,
} from "./methods/listMaterializedViews";
import { listRoutines, listRoutinesTool } from "./methods/listRoutines";
import {
  listTableColumns,
  listTableColumnsTool,
} from "./methods/listTableColumns";
import { getTableKeys, getTableKeysTool } from "./methods/getTableKeys";
import {
  listTableIndexes,
  listTableIndexesTool,
} from "./methods/listTableIndexes";
import {
  listTableTriggers,
  listTableTriggersTool,
} from "./methods/listTableTriggers";
import { executeQuery, executeQueryTool } from "./methods/executeQuery";
import { openTab, openTabTool } from "./methods/openTab";
import { switchTab, switchTabTool } from "./methods/switchTab";
import {
  listSavedQueries,
  listSavedQueriesTool,
} from "./methods/listSavedQueries";
import { getSavedQuery, getSavedQueryTool } from "./methods/getSavedQuery";
import {
  createSavedQuery,
  createSavedQueryTool,
} from "./methods/createSavedQuery";
import {
  updateSavedQuery,
  updateSavedQueryTool,
} from "./methods/updateSavedQuery";
import {
  CHANGE_ACCESS_HINTS,
  confirm,
  connectionDisplayName,
} from "./helpers";
import { buildEndedEntry, buildStartedEntry, hashToken } from "./auditLog";
import { redactMessage } from "@/lib/log/redact";
import {
  RpcServer,
  SocketServerPort,
  fromErrorObject,
  serializeBigInt,
} from "@beekeeperstudio/rpc/internal";
import { isMcpRequest, SocketServerTransport } from "./mcp/server";
import rawLog, { type LogFunctions } from "@bksLogger";
import type {
  CliClientSnapshot,
  CliServerOptions,
  McpCaller,
  McpClientSnapshot,
  PendingClient,
} from "./types";
import { waitForApproval } from "./mcp/approval";
import { errorResult, mcpError } from "./mcp/errors";
import {
  READ_ONLY,
  connectionProperty,
  simpleMcpTool,
  type McpTool,
} from "./mcp/toolShared";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import {
  CLIENT_INFO_META_KEY,
  McpServer,
  type CallToolResult,
  type ServerContext,
} from "@modelcontextprotocol/server";

const log = rawLog.scope("CliServer");

const PERMISSION_LABELS: Record<AccessKey, string> = {
  listSchemas: "list schemas",
  listTables: "list tables",
  listViews: "list views",
  listMaterializedViews: "list materialized views",
  listRoutines: "list routines",
  listTableColumns: "read table columns",
  getTableKeys: "read table keys",
  listTableIndexes: "read table indexes",
  listTableTriggers: "read table triggers",
  openTab: "open tabs",
  switchTab: "switch tabs",
  listSavedQueries: "list saved queries",
  getSavedQuery: "read saved queries",
  createSavedQuery: "create saved queries",
  updateSavedQuery: "edit saved queries",
};

const TOKENLESS_METHODS: readonly string[] = [
  "listOpenConnections",
  "requestAccess",
] satisfies MethodName[];

function normalizeClientName(raw: unknown): string {
  const name = typeof raw === "string" ? raw.trim().slice(0, 100) : "";
  return name || "Unknown client";
}

/** The socket server for bks. Refuses every call while the CLI is switched off, so bks can say so instead of finding nothing to talk to. */
export class CliServer extends RpcServer {
  private readonly options: CliServerOptions;
  private readonly bksConfig: CliServerOptions["bksConfig"];
  private readonly log?: LogFunctions;
  readonly pendingClients = new Map<string, PendingClient>();
  /** The tools MCP clients get, by the method whose permission and log name they use. */
  private readonly tools = new Map<MethodName, McpTool>();

  private readonly requestAccessTool = simpleMcpTool({
    name: "request_access",
    title: "Request access",
    description:
      "Ask the user to approve access to a connection. Other tools need this first. After the user denied or revoked access, only ask again if they want to.",
    inputSchema: {
      type: "object",
      properties: {
        connection: {
          type: "string",
          description:
            "Name or id of an open connection, from list_open_connections. Can be left out when only one connection is open.",
        },
      },
      required: [],
      additionalProperties: false,
    },
    annotations: {
      ...READ_ONLY,
      idempotentHint: true,
      title: "Request access",
    },
    handle: async (params, context) => {
      const connection = await this.selectConnection(params, context);

      if (!this.findMcpClient(connection.id, context.mcp.id)) {
        const pending = this.pendingClients.get(connection.id);
        let approval =
          pending?.mcpId === context.mcp.id ? pending.approval : null;
        if (!approval) {
          // The prompt outlives this call, so later calls can wait for the same answer.
          approval = this.requestAccess(
            { connection: connection.id, clientName: context.mcp.name },
            { ...context, signal: context.mcp.closed },
          );
          if (!pending) {
            this.pendingClients.set(connection.id, {
              name: normalizeClientName(context.mcp.name),
              mcpId: context.mcp.id,
              approval,
            });
            approval = approval.finally(() =>
              this.pendingClients.delete(connection.id),
            );
          }
        }
        await waitForApproval(
          approval,
          connection,
          context.signal,
          this.options.approvalWaitMs,
        );
      }

      context.client = this.findMcpClient(connection.id, context.mcp.id);

      return [
        `Access to "${connection.name}" (${connection.connectionType}) is approved.`,
        "The user chose what this client may read and run. Calls outside that fail with NOT_PERMITTED.",
      ].join("\n");
    },
  });

  private readonly revokeAccessTool = simpleMcpTool({
    name: "revoke_access",
    title: "Revoke access",
    description:
      "Give up this client's access to a connection. Later calls on it fail until request_access asks the user again.",
    inputSchema: {
      type: "object",
      properties: { connection: connectionProperty },
      required: [],
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: false,
      title: "Revoke access",
    },
    handle: async (_params, context) => {
      await this.revokeToken({ token: context.client.token }, context);
      return `Access to "${connectionDisplayName(context.state)}" is revoked.`;
    },
  });

  constructor(options: CliServerOptions) {
    super(options.port);

    this.options = options;
    this.bksConfig = options.bksConfig;
    this.log = options.log;

    this.identifyClient = this.identifyClient.bind(this);
    this.logActivityStarted = this.logActivityStarted.bind(this);
    this.logActivityEnded = this.logActivityEnded.bind(this);
    this.validateRequest = this.validateRequest.bind(this);
    this.requestAccess = this.requestAccess.bind(this);
    this.revokeToken = this.revokeToken.bind(this);
    this.handleMcpStream = this.handleMcpStream.bind(this);
  }

  initialize(): void {
    super.initialize();

    this.on("beforeReceive", this.identifyClient);
    this.on("beforeReceive", this.logActivityStarted);
    this.on("afterReceive", this.logActivityEnded);
    this.on("beforeInvocation", this.validateRequest);
    this.on("beforeInvocation", this.requirePermission);

    this.onRequest("listOpenConnections", listOpenConnections);
    this.onRequest("listSchemas", listSchemas);
    this.onRequest("listTables", listTables);
    this.onRequest("listViews", listViews);
    this.onRequest("listMaterializedViews", listMaterializedViews);
    this.onRequest("listRoutines", listRoutines);
    this.onRequest("listTableColumns", listTableColumns);
    this.onRequest("getTableKeys", getTableKeys);
    this.onRequest("listTableIndexes", listTableIndexes);
    this.onRequest("listTableTriggers", listTableTriggers);
    this.onRequest("executeQuery", executeQuery);
    this.onRequest("openTab", openTab);
    this.onRequest("switchTab", switchTab);
    this.onRequest("listSavedQueries", listSavedQueries);
    this.onRequest("getSavedQuery", getSavedQuery);
    this.onRequest("createSavedQuery", createSavedQuery);
    this.onRequest("updateSavedQuery", updateSavedQuery);
    this.onRequest("requestAccess", this.requestAccess);
    this.onRequest("revokeToken", this.revokeToken);

    this.tools.set("listOpenConnections", listOpenConnectionsTool);
    this.tools.set("listSchemas", listSchemasTool);
    this.tools.set("listTables", listTablesTool);
    this.tools.set("listViews", listViewsTool);
    this.tools.set("listMaterializedViews", listMaterializedViewsTool);
    this.tools.set("listRoutines", listRoutinesTool);
    this.tools.set("listTableColumns", listTableColumnsTool);
    this.tools.set("getTableKeys", getTableKeysTool);
    this.tools.set("listTableIndexes", listTableIndexesTool);
    this.tools.set("listTableTriggers", listTableTriggersTool);
    this.tools.set("executeQuery", executeQueryTool);
    this.tools.set("openTab", openTabTool);
    this.tools.set("switchTab", switchTabTool);
    this.tools.set("listSavedQueries", listSavedQueriesTool);
    this.tools.set("getSavedQuery", getSavedQueryTool);
    this.tools.set("createSavedQuery", createSavedQueryTool);
    this.tools.set("updateSavedQuery", updateSavedQueryTool);
    this.tools.set("requestAccess", this.requestAccessTool);
    this.tools.set("revokeToken", this.revokeAccessTool);

    if (this.port instanceof SocketServerPort) {
      this.port.onStream(isMcpRequest, this.handleMcpStream);
    }
  }

  private handleMcpStream(socket: net.Socket, received: string): void {
    const id = crypto.randomUUID();
    const closed = new AbortController();

    socket.once("close", () => {
      closed.abort();
      for (const connectionState of getConnectedStates()) {
        const client = this.findMcpClient(connectionState.id, id);
        if (client) {
          this.revokeClient(client.token);
        }
      }
    });

    serveStdio(
      () => {
        const server = new McpServer(
          {
            name: "beekeeper-studio",
            title: "Beekeeper Studio",
            description: globals.mcp.description,
            version: this.options.appVersion,
            websiteUrl: "https://beekeeperstudio.io",
            icons: [{ src: icon, mimeType: "image/png", sizes: ["64x64"] }],
          },
          {
            capabilities: { tools: { listChanged: false } },
            instructions: globals.mcp.instructions,
          },
        );

        for (const [method, tool] of this.tools) {
          server.registerTool(
            tool.name,
            tool.config,
            async (args: any, ctx: ServerContext): Promise<CallToolResult> => {
              const client =
                ctx.mcpReq.envelope?.[CLIENT_INFO_META_KEY] ??
                // For clients older than 2026-07-28
                server.server.getClientVersion();
              try {
                const response = await this.handleRequest(
                  {
                    jsonrpc: JSONRPC,
                    id: `mcp_${crypto.randomUUID()}`,
                    method,
                    params: args,
                  },
                  {
                    signal: ctx.mcpReq.signal,
                    handler: tool.handle,
                    context: {
                      mcp: {
                        id,
                        name:
                          client?.title?.trim() ||
                          client?.name?.trim() ||
                          "MCP client",
                        closed: closed.signal,
                      } satisfies McpCaller,
                    },
                  },
                );
                if (isErrorResponse(response)) {
                  throw fromErrorObject(response.id, response.error);
                }
                // Methods that only do something have nothing to return.
                const output = response.result ?? "Done.";
                const text =
                  typeof output === "string"
                    ? output
                    : JSON.stringify(output, serializeBigInt);
                return { content: [{ type: "text", text }] };
              } catch (error) {
                return errorResult(error);
              }
            },
          );
        }

        return server;
      },
      {
        transport: new SocketServerTransport(socket, received),
        onerror: (error) => log.warn("MCP connection error", error.message),
      },
    );
  }

  private findMcpClient(
    connectionId: string,
    mcpId: string,
  ): McpClientSnapshot | undefined {
    return state(connectionId).cliClients.find(
      (client): client is McpClientSnapshot =>
        "mcpId" in client && client.mcpId === mcpId,
    );
  }

  private async validateRequest(params: unknown, context: CliRequestContext) {
    if (this.bksConfig.cliSystem.disabled) {
      throw new CliError(
        "CLI_DISABLED",
        "The CLI is switched off in Beekeeper Studio.",
        {
          hint:
            "Turn on Enable CLI in Beekeeper Studio: " +
            "click the CLI icon at the bottom left, or open File > Config > CLI.",
        },
      );
    }

    const method = context.request.method;
    const token = params?.["token"];

    if (token == null && TOKENLESS_METHODS.includes(method)) {
      return;
    }

    if (context.mcp && !context.client) {
      const connection = await this.selectConnection(params ?? {}, context);
      throw mcpError(
        "NOT_APPROVED",
        `This client has no access to "${connection.name}".`,
        "Call `request_access` to ask the user for it. If they denied or revoked it, only ask again if they want to.",
      );
    }

    if (token == null && !context.mcp) {
      throw new CliError("NOT_APPROVED", "This command needs a token.", {
        hint:
          "Run `bks request-access`, approve it in Beekeeper Studio, " +
          "then pass the token it prints with --token.",
      });
    }

    if (!context.client) {
      throw new CliError("INVALID_TOKEN", "The token is not valid.", {
        hint: "Run `bks request-access` to get a new token.",
      });
    }
  }

  private identifyClient(context: CliRequestContext): void {
    const token = context.request.params?.["token"];
    const client = context.mcp
      ? this.identifyMcpClient(context.mcp, context.request.params)
      : getConnectedStates()
        .flatMap((connectionState) => connectionState.cliClients)
        .find((client) => client.token === token);

    if (!client) {
      return;
    }

    context.client = client;
    context.state = state(client.connectionId);
  }

  /** The MCP client's approval on the connection it named, or its only one when it named none. */
  private identifyMcpClient(
    caller: McpCaller,
    params: { connection?: string },
  ): McpClientSnapshot | undefined {
    const nameOrId = params?.connection?.trim();
    const states = getConnectedStates().filter((connectionState) =>
      nameOrId
        ? connectionState.id === nameOrId ||
          connectionDisplayName(connectionState).toLowerCase() ===
            nameOrId.toLowerCase()
        : this.findMcpClient(connectionState.id, caller.id),
    );
    return states.length === 1
      ? this.findMcpClient(states[0].id, caller.id)
      : undefined;
  }

  private logActivityStarted(context: CliRequestContext): void {
    const [entry] = redactMessage({
      data: [buildStartedEntry(context)],
    } as any).data;
    context.state?.rendererClient.notify("cli/activityStarted", entry);
    this.log?.info(entry);
  }

  private logActivityEnded(
    context: CliRequestContext,
    response: JSONRPCResponse,
  ): void {
    const [entry] = redactMessage({
      data: [buildEndedEntry(context, response)],
    } as any).data;
    context.state?.rendererClient.notify("cli/activityEnded", entry);
    this.log?.info(entry);
  }

  private async requirePermission(
    _params: unknown,
    context: CliRequestContext,
  ): Promise<void> {
    const method = context.request.method;

    if (TOKENLESS_METHODS.includes(method)) {
      return;
    }

    const permission = context.client.access[method];

    if (permission === "deny") {
      throw new CliError(
        "NOT_PERMITTED",
        `This client is not allowed to ${PERMISSION_LABELS[method]} on this connection.`,
        CHANGE_ACCESS_HINTS,
      );
    }

    if (permission === "always-ask") {
      await confirm(context, PERMISSION_LABELS[method]);
    }
  }

  /** The open connection with this id or name, or the only open one. */
  private async selectConnection(
    params: { connection?: string },
    context: CliRequestContext,
  ): Promise<OpenConnection> {
    const result = await listOpenConnections({}, context);
    const all = result.connections;
    const details = { connections: all };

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
          item.name.toLowerCase() === needle,
      );
      if (matches.length === 0) {
        throw new CliError(
          "UNKNOWN_CONNECTION",
          `No open connection is named "${params.connection}".`,
          {
            hint:
              "Pass --connection with the exact name or id " +
              "of one of the open connections below.",
            mcpHint:
              "Pass `connection` with the exact name or id " +
              "of one of the open connections below.",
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
            mcpHint:
              "Pass `connection` with the id of one of the open connections below.",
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
          mcpHint:
            "Pass `connection` with the name or id " +
            "of one of the open connections below.",
          details,
        },
      );
    }

    return selected;
  }

  /** Makes a token for the client once the user approves it on a connection. */
  private async requestAccess(
    params: RequestAccessParams,
    context: CliRequestContext,
  ): Promise<RequestAccessResult> {
    const selected = await this.selectConnection(params, context);

    const pending = this.pendingClients.get(selected.id);
    const isOwn = context.mcp && pending?.mcpId === context.mcp.id;
    if (pending && !isOwn) {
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
    const clientName = normalizeClientName(params.clientName);
    const requester: ApprovalRequester = {
      token,
      clientName,
      connectionName: selected.name,
      readOnlyMode: selected.readOnlyMode,
    };

    if (!isOwn) {
      this.pendingClients.set(selected.id, { name: clientName });
    }
    let reply: Access | false;
    try {
      reply = await state(selected.id).rendererClient.request(
        "cli/requestAccess",
        { ...requester },
        { signal: context.signal },
      );
    } catch (error) {
      if (context.signal?.aborted || error.code === "APPROVAL_DENIED") {
        reply = false;
      } else {
        throw error;
      }
    } finally {
      if (!isOwn) {
        this.pendingClients.delete(selected.id);
      }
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
    const connectionState = state(selected.id);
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
      "cli/clientsChanged",
      connectionState.cliClients,
    );
    return { token };
  }

  private async revokeToken(
    params: RevokeTokenParams,
    _context: CliRequestContext,
  ): Promise<void> {
    this.revokeClient(params.token);
  }

  /** Removes the client's approval on every connection. */
  revokeClient(token: string): void {
    for (const connectionState of getConnectedStates()) {
      const remaining = connectionState.cliClients.filter(
        (client) => client.token !== token,
      );
      if (remaining.length !== connectionState.cliClients.length) {
        connectionState.cliClients = remaining;
        connectionState.rendererClient?.notify(
          "cli/clientsChanged",
          connectionState.cliClients,
        );
      }
    }
  }
}
