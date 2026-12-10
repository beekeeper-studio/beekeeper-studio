import {
  CLIENT_INFO_META_KEY,
  fromJsonSchema,
  McpServer,
  type CallToolResult,
  type Implementation,
  type JsonSchemaType,
  type ServerContext,
  type ToolAnnotations,
} from "@modelcontextprotocol/server";
import { MAX_QUERY_ROWS, TAB_TYPES, type TabType } from "@beekeeperstudio/rpc";
import { toMarkdown } from "@/cli/markdown";
import { errorResult, mcpError } from "./errors";
import {
  DEFAULT_MAX_ROWS,
  formatConnections,
  formatQuery,
  formatSavedQuery,
} from "./format";
import type { CallContext, McpSession } from "./session";

/** How often a waiting tool call tells the client it is still alive, when the client asked for progress. */
const DEFAULT_PROGRESS_INTERVAL_MS = 5_000;

/** Shown in the approval request when the MCP client doesn't say who it is. */
const UNKNOWN_CLIENT_NAME = "MCP client";

const INSTRUCTIONS = [
  "These tools work with the database connections that are open in the Beekeeper Studio desktop app.",
  "The first call for a connection asks the user to approve access in the app. If a tool reports APPROVAL_PENDING, ask the user to answer the request in Beekeeper Studio, then call the tool again.",
  "The user chooses what this client may read and run. A call outside that fails with NOT_PERMITTED; don't retry it.",
  "With several connections open, pass `connection` with a name or id from list_open_connections.",
  "Some calls wait for the user to confirm them in the app, so they can take a while.",
].join("\n");

const READ_ONLY: ToolAnnotations = {
  readOnlyHint: true,
  openWorldHint: false,
};

const connectionProperty: JsonSchemaType = {
  type: "string",
  description:
    "Name or id of an open connection, from list_open_connections. Can be left out when only one connection is open, or only one is approved.",
};

const schemaProperty: JsonSchemaType = {
  type: "string",
  description: "Only this schema.",
};

const tableProperties: Record<string, JsonSchemaType> = {
  connection: connectionProperty,
  name: {
    type: "string",
    minLength: 1,
    description:
      "Table or view name. Also accepts schema.name when `schema` is left out.",
  },
  schema: { type: "string", description: "Schema of the table or view." },
};

const sqlProperty: JsonSchemaType = { type: "string", minLength: 1 };

const savedQueryIdProperty: JsonSchemaType = {
  type: "integer",
  minimum: 1,
  description: "Id of the saved query, from list_saved_queries.",
};

export interface CreateMcpServerOptions {
  /** The app's version, reported to the MCP client. */
  version: string;
  /** Rows per statement that execute_query returns by default. */
  maxRows?: number;
  progressIntervalMs?: number;
}

interface ToolSpec<Args> {
  title: string;
  description: string;
  properties?: Record<string, JsonSchemaType>;
  required?: (keyof Args & string)[];
  annotations: ToolAnnotations;
  run(args: Args, context: CallContext): Promise<string>;
}

interface ConnectionArgs {
  connection?: string;
}

interface SchemaArgs extends ConnectionArgs {
  schema?: string;
}

interface TableArgs extends ConnectionArgs {
  name: string;
  schema?: string;
}

/** `schema.name` names a table in a schema, unless `schema` is given: then the dot is part of the name. */
function tableTarget(args: TableArgs): { name: string; schema?: string } {
  if (args.schema) {
    return { name: args.name, schema: args.schema };
  }
  const parts = args.name.split(".");
  if (parts.length === 2 && parts[0] && parts[1]) {
    return { schema: parts[0], name: parts[1] };
  }
  return { name: args.name };
}

function clientName(server: McpServer, context: ServerContext): string {
  // 2026-07-28 clients send their info with every request; older ones once, in initialize.
  const envelope = context.mcpReq.envelope as Record<string, unknown> | undefined;
  const info = (envelope?.[CLIENT_INFO_META_KEY] ??
    server.server.getClientVersion()) as Implementation | undefined;
  return info?.title || info?.name || UNKNOWN_CLIENT_NAME;
}

/** Sends progress while the call waits on the app, so clients that reset their timeout on progress keep waiting. */
function keepAlive(context: ServerContext, intervalMs: number): () => void {
  const progressToken = context.mcpReq._meta?.progressToken;
  if (progressToken === undefined) {
    return () => {};
  }
  let progress = 0;
  const timer = setInterval(() => {
    progress += 1;
    context.mcpReq
      .notify({
        method: "notifications/progress",
        params: {
          progressToken,
          progress,
          message: "Waiting for Beekeeper Studio",
        },
      })
      .catch(() => {});
  }, intervalMs);
  return () => clearInterval(timer);
}

/**
 * The MCP server for one connection from `bks mcp`. There is a tool for each
 * CLI method a client can be approved for, named after it; every one goes
 * through `session`, which holds the tokens.
 */
export function createMcpServer(
  session: McpSession,
  options: CreateMcpServerOptions,
): McpServer {
  const maxRows = options.maxRows ?? DEFAULT_MAX_ROWS;
  const progressIntervalMs =
    options.progressIntervalMs ?? DEFAULT_PROGRESS_INTERVAL_MS;
  const server = new McpServer(
    {
      name: "beekeeper-studio",
      title: "Beekeeper Studio",
      version: options.version,
    },
    { instructions: INSTRUCTIONS },
  );

  function tool<Args>(name: string, spec: ToolSpec<Args>): void {
    // Plain JSON Schema rather than zod: a zod 4 dependency in studio would
    // change the zod that @mongosh's packages resolve as their peer.
    const inputSchema = fromJsonSchema<Args>({
      type: "object",
      properties: spec.properties ?? {},
      required: spec.required ?? [],
      additionalProperties: false,
    });
    server.registerTool(
      name,
      {
        title: spec.title,
        description: spec.description,
        inputSchema,
        annotations: { ...spec.annotations, title: spec.title },
      },
      async (args: Args, context: ServerContext): Promise<CallToolResult> => {
        const stop = keepAlive(context, progressIntervalMs);
        try {
          const text = await spec.run(args, {
            signal: context.mcpReq.signal,
            clientName: () => clientName(server, context),
          });
          return { content: [{ type: "text", text }] };
        } catch (error) {
          return errorResult(error);
        } finally {
          stop();
        }
      },
    );
  }

  tool<Record<string, never>>("list_open_connections", {
    title: "List open connections",
    description:
      "List the database connections open in Beekeeper Studio, and whether this client has access to each. Needs no approval.",
    annotations: READ_ONLY,
    async run(_args, context) {
      return formatConnections(await session.connections(context.signal));
    },
  });

  tool<ConnectionArgs>("request_access", {
    title: "Request access",
    description:
      "Ask the user to approve access to a connection. Other tools ask on their own the first time; use this to ask ahead of time, or to ask again after the user denied or revoked access.",
    properties: { connection: connectionProperty },
    annotations: { ...READ_ONLY, idempotentHint: true },
    async run(args, context) {
      const grant = await session.access(args.connection, context, {
        explicit: true,
      });
      return [
        `Access to "${grant.connection.name}" (${grant.connection.connectionType}) is approved.`,
        "The user chose what this client may read and run. Calls outside that fail with NOT_PERMITTED.",
      ].join("\n");
    },
  });

  tool<ConnectionArgs>("list_schemas", {
    title: "List schemas",
    description: "List the schemas in the database.",
    properties: { connection: connectionProperty },
    annotations: READ_ONLY,
    async run(args, context) {
      const { value } = await session.run(
        args.connection,
        context,
        "listSchemas",
        {},
      );
      return toMarkdown("schemas", value);
    },
  });

  tool<SchemaArgs>("list_tables", {
    title: "List tables",
    description: "List the tables in the database.",
    properties: { connection: connectionProperty, schema: schemaProperty },
    annotations: READ_ONLY,
    async run(args, context) {
      const { value } = await session.run(args.connection, context, "listTables", {
        schema: args.schema,
      });
      return toMarkdown("tables", value);
    },
  });

  tool<SchemaArgs>("list_views", {
    title: "List views",
    description: "List the views in the database.",
    properties: { connection: connectionProperty, schema: schemaProperty },
    annotations: READ_ONLY,
    async run(args, context) {
      const { value } = await session.run(args.connection, context, "listViews", {
        schema: args.schema,
      });
      return toMarkdown("views", value);
    },
  });

  tool<SchemaArgs>("list_materialized_views", {
    title: "List materialized views",
    description: "List the materialized views in the database.",
    properties: { connection: connectionProperty, schema: schemaProperty },
    annotations: READ_ONLY,
    async run(args, context) {
      const { value } = await session.run(
        args.connection,
        context,
        "listMaterializedViews",
        { schema: args.schema },
      );
      return toMarkdown("materializedViews", value);
    },
  });

  tool<SchemaArgs>("list_routines", {
    title: "List routines",
    description: "List the functions and procedures in the database.",
    properties: { connection: connectionProperty, schema: schemaProperty },
    annotations: READ_ONLY,
    async run(args, context) {
      const { value } = await session.run(
        args.connection,
        context,
        "listRoutines",
        { schema: args.schema },
      );
      return toMarkdown("routines", value);
    },
  });

  tool<TableArgs>("list_table_columns", {
    title: "List table columns",
    description: "List the columns of a table or view, with their types.",
    properties: tableProperties,
    required: ["name"],
    annotations: READ_ONLY,
    async run(args, context) {
      const { value } = await session.run(
        args.connection,
        context,
        "listTableColumns",
        tableTarget(args),
      );
      return toMarkdown("columns", value);
    },
  });

  tool<TableArgs>("get_table_keys", {
    title: "Get table keys",
    description:
      "Get the primary key and the foreign keys of a table. Views have none.",
    properties: tableProperties,
    required: ["name"],
    annotations: READ_ONLY,
    async run(args, context) {
      const { value } = await session.run(
        args.connection,
        context,
        "getTableKeys",
        tableTarget(args),
      );
      return toMarkdown("keys", value);
    },
  });

  tool<TableArgs>("list_table_indexes", {
    title: "List table indexes",
    description: "List the indexes of a table. Views have none.",
    properties: tableProperties,
    required: ["name"],
    annotations: READ_ONLY,
    async run(args, context) {
      const { value } = await session.run(
        args.connection,
        context,
        "listTableIndexes",
        tableTarget(args),
      );
      return toMarkdown("indexes", value);
    },
  });

  tool<TableArgs>("list_table_triggers", {
    title: "List table triggers",
    description: "List the triggers of a table. Views have none.",
    properties: tableProperties,
    required: ["name"],
    annotations: READ_ONLY,
    async run(args, context) {
      const { value } = await session.run(
        args.connection,
        context,
        "listTableTriggers",
        tableTarget(args),
      );
      return toMarkdown("triggers", value);
    },
  });

  tool<ConnectionArgs & { sql: string; max_rows?: number }>("execute_query", {
    title: "Execute a query",
    description: [
      `Run SQL and return the results, at most \`max_rows\` rows per statement (${maxRows} when left out).`,
      "Runs only the statement types the user approved for this client; anything else fails with NOT_PERMITTED and nothing runs.",
      "Some statements first wait for the user to confirm them in Beekeeper Studio, where the user can also edit the SQL. The result then shows the SQL that ran.",
    ].join(" "),
    properties: {
      connection: connectionProperty,
      sql: { ...sqlProperty, description: "SQL to run. May hold several statements." },
      max_rows: {
        type: "integer",
        minimum: 1,
        maximum: MAX_QUERY_ROWS,
        description: `Rows to return per statement. ${maxRows} when left out.`,
      },
    },
    required: ["sql"],
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    },
    async run(args, context) {
      const { value } = await session.run(
        args.connection,
        context,
        "executeQuery",
        { sql: args.sql },
      );
      return formatQuery(value, args.max_rows ?? maxRows);
    },
  });

  tool<ConnectionArgs & { tab?: TabType; sql?: string }>("open_tab", {
    title: "Open a tab",
    description:
      "Open a new query tab in Beekeeper Studio and switch to it, prefilled with SQL for the user to review and run. The SQL is not run.",
    properties: {
      connection: connectionProperty,
      tab: {
        type: "string",
        enum: [...TAB_TYPES],
        description: "Type of tab. query when left out.",
      },
      sql: { type: "string", description: "SQL to put in the tab." },
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: false,
    },
    async run(args, context) {
      const tab = args.tab ?? "query";
      const { value } = await session.run(args.connection, context, "openTab", {
        tab,
        sql: args.sql,
      });
      return `Opened ${tab} tab ${value.tabId} in Beekeeper Studio.`;
    },
  });

  tool<ConnectionArgs & { tab_id: number }>("switch_tab", {
    title: "Switch tab",
    description:
      "Switch Beekeeper Studio to an open tab, by the id open_tab returned.",
    properties: {
      connection: connectionProperty,
      tab_id: { type: "integer", minimum: 1, description: "Id of the tab." },
    },
    required: ["tab_id"],
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    async run(args, context) {
      await session.run(args.connection, context, "switchTab", {
        tabId: args.tab_id,
      });
      return `Switched to tab ${args.tab_id}.`;
    },
  });

  tool<ConnectionArgs>("list_saved_queries", {
    title: "List saved queries",
    description:
      "List the queries saved in Beekeeper Studio, with the start of each one's SQL.",
    properties: { connection: connectionProperty },
    annotations: READ_ONLY,
    async run(args, context) {
      const { value } = await session.run(
        args.connection,
        context,
        "listSavedQueries",
        {},
      );
      return toMarkdown("savedQueries", value);
    },
  });

  tool<ConnectionArgs & { id: number }>("get_saved_query", {
    title: "Get a saved query",
    description: "Get a saved query, its full SQL included.",
    properties: { connection: connectionProperty, id: savedQueryIdProperty },
    required: ["id"],
    annotations: READ_ONLY,
    async run(args, context) {
      const { value } = await session.run(
        args.connection,
        context,
        "getSavedQuery",
        { id: args.id },
      );
      return formatSavedQuery(value.savedQuery);
    },
  });

  tool<ConnectionArgs & { title: string; sql: string }>("create_saved_query", {
    title: "Save a query",
    description: "Save a new query in Beekeeper Studio.",
    properties: {
      connection: connectionProperty,
      title: { type: "string", minLength: 1, description: "Title of the query." },
      sql: { ...sqlProperty, description: "SQL to save." },
    },
    required: ["title", "sql"],
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    async run(args, context) {
      const { value } = await session.run(
        args.connection,
        context,
        "createSavedQuery",
        { title: args.title, text: args.sql },
      );
      return `Saved query ${value.savedQuery.id} "${value.savedQuery.title}" was created.`;
    },
  });

  tool<ConnectionArgs & { id: number; title?: string; sql?: string }>(
    "update_saved_query",
    {
      title: "Update a saved query",
      description: "Change the title, the SQL, or both, of a saved query.",
      properties: {
        connection: connectionProperty,
        id: savedQueryIdProperty,
        title: { type: "string", minLength: 1, description: "New title." },
        sql: { ...sqlProperty, description: "New SQL." },
      },
      required: ["id"],
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
      async run(args, context) {
        if (args.title === undefined && args.sql === undefined) {
          throw mcpError("USAGE", "Pass a new `title`, new `sql`, or both.");
        }
        await session.run(args.connection, context, "updateSavedQuery", {
          id: args.id,
          title: args.title,
          text: args.sql,
        });
        return `Saved query ${args.id} was updated.`;
      },
    },
  );

  return server;
}
