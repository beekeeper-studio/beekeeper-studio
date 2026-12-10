import { MAX_QUERY_ROWS, TAB_TYPES, type TabType } from "@beekeeperstudio/rpc";
import { toMarkdown } from "@/cli/markdown";
import { mcpError } from "./errors";
import {
  DEFAULT_MAX_ROWS,
  formatConnections,
  formatQuery,
  formatSavedQuery,
} from "./format";
import type { CallContext, McpSession } from "./session";

/** A JSON Schema fragment. Plain data so the app needs no MCP SDK. */
type JsonSchema = Record<string, unknown>;

/** One MCP tool: how it is described to the model, and what it runs. */
export interface McpTool {
  name: string;
  title: string;
  description: string;
  inputSchema: {
    type: "object";
    properties: Record<string, JsonSchema>;
    required: string[];
    additionalProperties: false;
  };
  annotations: Record<string, unknown>;
  run(session: McpSession, args: any, context: CallContext): Promise<string>;
}

const READ_ONLY = { readOnlyHint: true, openWorldHint: false };

const connectionProperty: JsonSchema = {
  type: "string",
  description:
    "Name or id of an open connection, from list_open_connections. Can be left out when only one connection is open, or only one is approved.",
};

const schemaProperty: JsonSchema = {
  type: "string",
  description: "Only this schema.",
};

const tableProperties: Record<string, JsonSchema> = {
  connection: connectionProperty,
  name: {
    type: "string",
    minLength: 1,
    description:
      "Table or view name. Also accepts schema.name when `schema` is left out.",
  },
  schema: { type: "string", description: "Schema of the table or view." },
};

const sqlProperty: JsonSchema = { type: "string", minLength: 1 };

const savedQueryIdProperty: JsonSchema = {
  type: "integer",
  minimum: 1,
  description: "Id of the saved query, from list_saved_queries.",
};

interface TableArgs {
  connection?: string;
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

function define(
  name: string,
  spec: {
    title: string;
    description: string;
    properties?: Record<string, JsonSchema>;
    required?: string[];
    annotations: Record<string, unknown>;
    run(session: McpSession, args: any, context: CallContext): Promise<string>;
  },
): McpTool {
  return {
    name,
    title: spec.title,
    description: spec.description,
    inputSchema: {
      type: "object",
      properties: spec.properties ?? {},
      required: spec.required ?? [],
      additionalProperties: false,
    },
    annotations: { ...spec.annotations, title: spec.title },
    run: spec.run,
  };
}

/** The MCP tools, one per CLI method a client can be approved for. */
export const MCP_TOOLS: McpTool[] = [
  define("list_open_connections", {
    title: "List open connections",
    description:
      "List the database connections open in Beekeeper Studio, and whether this client has access to each. Needs no approval.",
    annotations: READ_ONLY,
    async run(session, _args, context) {
      return formatConnections(await session.connections(context.signal));
    },
  }),

  define("request_access", {
    title: "Request access",
    description:
      "Ask the user to approve access to a connection. Other tools ask on their own the first time; use this to ask ahead of time, or to ask again after the user denied or revoked access.",
    properties: { connection: connectionProperty },
    annotations: { ...READ_ONLY, idempotentHint: true },
    async run(session, args, context) {
      const grant = await session.access(args.connection, context, {
        explicit: true,
      });
      return [
        `Access to "${grant.connection.name}" (${grant.connection.connectionType}) is approved.`,
        "The user chose what this client may read and run. Calls outside that fail with NOT_PERMITTED.",
      ].join("\n");
    },
  }),

  define("list_schemas", {
    title: "List schemas",
    description: "List the schemas in the database.",
    properties: { connection: connectionProperty },
    annotations: READ_ONLY,
    async run(session, args, context) {
      const { value } = await session.run(
        args.connection,
        context,
        "listSchemas",
        {},
      );
      return toMarkdown("schemas", value);
    },
  }),

  define("list_tables", {
    title: "List tables",
    description: "List the tables in the database.",
    properties: { connection: connectionProperty, schema: schemaProperty },
    annotations: READ_ONLY,
    async run(session, args, context) {
      const { value } = await session.run(
        args.connection,
        context,
        "listTables",
        { schema: args.schema },
      );
      return toMarkdown("tables", value);
    },
  }),

  define("list_views", {
    title: "List views",
    description: "List the views in the database.",
    properties: { connection: connectionProperty, schema: schemaProperty },
    annotations: READ_ONLY,
    async run(session, args, context) {
      const { value } = await session.run(
        args.connection,
        context,
        "listViews",
        { schema: args.schema },
      );
      return toMarkdown("views", value);
    },
  }),

  define("list_materialized_views", {
    title: "List materialized views",
    description: "List the materialized views in the database.",
    properties: { connection: connectionProperty, schema: schemaProperty },
    annotations: READ_ONLY,
    async run(session, args, context) {
      const { value } = await session.run(
        args.connection,
        context,
        "listMaterializedViews",
        { schema: args.schema },
      );
      return toMarkdown("materializedViews", value);
    },
  }),

  define("list_routines", {
    title: "List routines",
    description: "List the functions and procedures in the database.",
    properties: { connection: connectionProperty, schema: schemaProperty },
    annotations: READ_ONLY,
    async run(session, args, context) {
      const { value } = await session.run(
        args.connection,
        context,
        "listRoutines",
        { schema: args.schema },
      );
      return toMarkdown("routines", value);
    },
  }),

  define("list_table_columns", {
    title: "List table columns",
    description: "List the columns of a table or view, with their types.",
    properties: tableProperties,
    required: ["name"],
    annotations: READ_ONLY,
    async run(session, args, context) {
      const { value } = await session.run(
        args.connection,
        context,
        "listTableColumns",
        tableTarget(args),
      );
      return toMarkdown("columns", value);
    },
  }),

  define("get_table_keys", {
    title: "Get table keys",
    description:
      "Get the primary key and the foreign keys of a table. Views have none.",
    properties: tableProperties,
    required: ["name"],
    annotations: READ_ONLY,
    async run(session, args, context) {
      const { value } = await session.run(
        args.connection,
        context,
        "getTableKeys",
        tableTarget(args),
      );
      return toMarkdown("keys", value);
    },
  }),

  define("list_table_indexes", {
    title: "List table indexes",
    description: "List the indexes of a table. Views have none.",
    properties: tableProperties,
    required: ["name"],
    annotations: READ_ONLY,
    async run(session, args, context) {
      const { value } = await session.run(
        args.connection,
        context,
        "listTableIndexes",
        tableTarget(args),
      );
      return toMarkdown("indexes", value);
    },
  }),

  define("list_table_triggers", {
    title: "List table triggers",
    description: "List the triggers of a table. Views have none.",
    properties: tableProperties,
    required: ["name"],
    annotations: READ_ONLY,
    async run(session, args, context) {
      const { value } = await session.run(
        args.connection,
        context,
        "listTableTriggers",
        tableTarget(args),
      );
      return toMarkdown("triggers", value);
    },
  }),

  define("execute_query", {
    title: "Execute a query",
    description: [
      `Run SQL and return the results, at most \`max_rows\` rows per statement (${DEFAULT_MAX_ROWS} when left out).`,
      "Runs only the statement types the user approved for this client; anything else fails with NOT_PERMITTED and nothing runs.",
      "Some statements first wait for the user to confirm them in Beekeeper Studio, where the user can also edit the SQL. The result then shows the SQL that ran.",
    ].join(" "),
    properties: {
      connection: connectionProperty,
      sql: {
        ...sqlProperty,
        description: "SQL to run. May hold several statements.",
      },
      max_rows: {
        type: "integer",
        minimum: 1,
        maximum: MAX_QUERY_ROWS,
        description: `Rows to return per statement. ${DEFAULT_MAX_ROWS} when left out.`,
      },
    },
    required: ["sql"],
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    },
    async run(session, args, context) {
      const { value } = await session.run(
        args.connection,
        context,
        "executeQuery",
        { sql: args.sql },
      );
      return formatQuery(value, args.max_rows ?? DEFAULT_MAX_ROWS);
    },
  }),

  define("open_tab", {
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
    async run(session, args, context) {
      const tab: TabType = args.tab ?? "query";
      const { value } = await session.run(args.connection, context, "openTab", {
        tab,
        sql: args.sql,
      });
      return `Opened ${tab} tab ${value.tabId} in Beekeeper Studio.`;
    },
  }),

  define("switch_tab", {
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
    async run(session, args, context) {
      await session.run(args.connection, context, "switchTab", {
        tabId: args.tab_id,
      });
      return `Switched to tab ${args.tab_id}.`;
    },
  }),

  define("list_saved_queries", {
    title: "List saved queries",
    description:
      "List the queries saved in Beekeeper Studio, with the start of each one's SQL.",
    properties: { connection: connectionProperty },
    annotations: READ_ONLY,
    async run(session, args, context) {
      const { value } = await session.run(
        args.connection,
        context,
        "listSavedQueries",
        {},
      );
      return toMarkdown("savedQueries", value);
    },
  }),

  define("get_saved_query", {
    title: "Get a saved query",
    description: "Get a saved query, its full SQL included.",
    properties: { connection: connectionProperty, id: savedQueryIdProperty },
    required: ["id"],
    annotations: READ_ONLY,
    async run(session, args, context) {
      const { value } = await session.run(
        args.connection,
        context,
        "getSavedQuery",
        { id: args.id },
      );
      return formatSavedQuery(value.savedQuery);
    },
  }),

  define("create_saved_query", {
    title: "Save a query",
    description: "Save a new query in Beekeeper Studio.",
    properties: {
      connection: connectionProperty,
      title: {
        type: "string",
        minLength: 1,
        description: "Title of the query.",
      },
      sql: { ...sqlProperty, description: "SQL to save." },
    },
    required: ["title", "sql"],
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    async run(session, args, context) {
      const { value } = await session.run(
        args.connection,
        context,
        "createSavedQuery",
        { title: args.title, text: args.sql },
      );
      return `Saved query ${value.savedQuery.id} "${value.savedQuery.title}" was created.`;
    },
  }),

  define("update_saved_query", {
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
    async run(session, args, context) {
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
  }),
];

/** The tools by name, for tools/call. */
export const MCP_TOOLS_BY_NAME: Map<string, McpTool> = new Map(
  MCP_TOOLS.map((tool) => [tool.name, tool]),
);
