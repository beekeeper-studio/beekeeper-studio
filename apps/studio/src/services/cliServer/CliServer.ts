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
  RequestOptions,
} from "@beekeeperstudio/rpc";
import {
  JSONRPC,
  type JSONRPCRequest,
  type JSONRPCResponse,
} from "json-rpc-2.0";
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
import { CHANGE_ACCESS_HINTS, confirm } from "./helpers";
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
  McpClientSnapshot,
  PendingClient,
} from "./types";
import { requestAccessTool, revokeAccessTool } from "./mcp/accessTools";
import { errorResult, mcpError } from "./mcp/errors";
import { limitQuery } from "./mcp/limitQuery";
import type { McpTool } from "./mcp/toolShared";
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
    this.createMcpBridge = this.createMcpBridge.bind(this);
  }

  initialize(): void {
    super.initialize();

    this.on("beforeReceive", this.identifyClient);
    this.on("beforeReceive", this.logActivityStarted);
    this.on("afterReceive", this.logActivityEnded);
    this.on("afterReceive", this.limitMcpResult);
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
    this.tools.set("requestAccess", requestAccessTool);
    this.tools.set("revokeToken", revokeAccessTool);

    if (this.port instanceof SocketServerPort) {
      this.port.onStream(isMcpRequest, this.createMcpBridge);
    }
  }

  private createMcpBridge(socket: net.Socket, received: string): void {
    const id = crypto.randomUUID();

    socket.once("close", () => {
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

        for (const [method, { name, ...config }] of this.tools) {
          server.registerTool(
            name,
            config,
            async (
              args: unknown,
              ctx: ServerContext,
            ): Promise<CallToolResult> => {
              const client =
                ctx.mcpReq.envelope?.[CLIENT_INFO_META_KEY] ??
                // For clients older than 2026-07-28
                server.server.getClientVersion();
              try {
                const request: JSONRPCRequest = {
                  jsonrpc: JSONRPC,
                  id: `mcp_${crypto.randomUUID()}`,
                  method,
                  params: args,
                };
                const context: Partial<CliRequestContext> = {
                  mcp: {
                    id,
                    name:
                      client?.title?.trim() ||
                      client?.name?.trim() ||
                      "MCP client",
                  },
                };
                const response = await this.handleRequest(request, {
                  signal: ctx.mcpReq.signal,
                  context,
                });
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
    if (context.mcp) {
      const connectionId = context.request.params?.["connection"];
      const approved = getConnectedStates().filter(
        (connectionState) =>
          (!connectionId || connectionState.id === connectionId) &&
          this.findMcpClient(connectionState.id, context.mcp.id),
      );

      if (approved.length === 1) {
        context.state = approved[0];
        context.client = this.findMcpClient(approved[0].id, context.mcp.id);
      }
      return;
    }

    const token = context.request.params?.["token"];
    if (token == null) {
      return;
    }

    const client = getConnectedStates()
      .flatMap((connectionState) => connectionState.cliClients)
      .find((client) => client.token === token);

    if (!client) {
      return;
    }

    context.client = client;
    context.state = state(client.connectionId);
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

  /** Keeps a query result small enough for a model's context. */
  private limitMcpResult(
    context: CliRequestContext,
    response: JSONRPCResponse,
  ): void {
    if (
      context.mcp &&
      context.request.method === "executeQuery" &&
      !isErrorResponse(response)
    ) {
      response.result = limitQuery(
        response.result,
        context.request.params["max_rows"],
      );
    }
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
            mcpHint:
              "Pass `connection` with the id of one of the open connections below.",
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
            "Pass `connection` with the id of one of the open connections below.",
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

    if (context.mcp) {
      context.client = this.findMcpClient(selected.id, context.mcp.id);

      if (context.client) {
        return null;
      }
    }

    const pending = this.pendingClients.get(selected.id);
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
    const clientName = normalizeClientName(
      context.mcp?.name ?? params.clientName,
    );
    const requester: ApprovalRequester = {
      token,
      clientName,
      connectionName: selected.name,
      readOnlyMode: selected.readOnlyMode,
    };

    this.pendingClients.set(selected.id, { name: clientName });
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
      this.pendingClients.delete(selected.id);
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
    // An MCP client is recognized by its socket and must not see the token.
    return context.mcp ? null : { token };
  }

  private async revokeToken(
    _params: RevokeTokenParams,
    context: CliRequestContext,
  ): Promise<void> {
    this.revokeClient(context.client.token);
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
