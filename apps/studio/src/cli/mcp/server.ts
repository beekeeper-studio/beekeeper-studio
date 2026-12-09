import type { Readable, Writable } from "stream";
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
import { serveStdio, StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import {
  Client,
  ENTITY_TYPES,
  EntityType,
  MAX_QUERY_ROWS,
} from "@beekeeperstudio/rpc";
import { parentProcessName, parseTableName, tableTarget } from "@/cli/helpers";
import { toMarkdown } from "@/cli/markdown";
import { errorResult, mcpError } from "./errors";
import {
  formatConnections,
  formatQuery,
  formatSavedQuery,
  rewriteWarnings,
} from "./format";
import { DEFAULT_MAX_ROWS } from "./limits";
import { CallContext, McpSession } from "./session";

/** How often a waiting tool call tells the client it is still alive, when the client asked for progress. */
const DEFAULT_PROGRESS_INTERVAL_MS = 5_000;

const INSTRUCTIONS = [
  "These tools work with the database connections that are open in the Beekeeper Studio desktop app.",
  "The first call for a connection asks the user to approve access in the app. If a tool reports APPROVAL_PENDING, ask the user to answer the request in Beekeeper Studio, then call the tool again.",
  "The user chooses what this client may read and run. A call outside that fails with NOT_PERMITTED; don't retry it.",
  "With several connections open, pass `connection` with a name or id from list_connections.",
  "Some calls wait for the user to confirm them in the app, so they can take a while.",
].join("\n");

const READ_ONLY: ToolAnnotations = {
  readOnlyHint: true,
  openWorldHint: false,
};

const connectionProperty: JsonSchemaType = {
  type: "string",
  description:
    "Name or id of an open connection, from list_connections. Can be left out when only one connection is open, or only one is approved.",
};

const sqlProperty: JsonSchemaType = { type: "string", minLength: 1 };

const savedQueryIdProperty: JsonSchemaType = {
  type: "integer",
  minimum: 1,
  description: "Id of the saved query, from list_saved_queries.",
};

export interface CreateMcpServerOptions {
  version: string;
  /** Name shown in approval requests. Defaults to the name the MCP client reports. */
  clientName?: string;
  /** Rows per statement that run_query returns by default. */
  maxRows?: number;
  progressIntervalMs?: number;
}

interface Tool<Args> {
  title: string;
  description: string;
  properties?: Record<string, JsonSchemaType>;
  required?: (keyof Args & string)[];
  annotations: ToolAnnotations;
  run(args: Args, context: CallContext): Promise<string>;
}

function clientName(
  server: McpServer,
  context: ServerContext,
  configured?: string,
): string {
  if (configured) {
    return configured;
  }
  // 2026-07-28 clients send their info with every request; older ones once, in initialize.
  const envelope = context.mcpReq.envelope as Record<string, unknown> | undefined;
  const info = (envelope?.[CLIENT_INFO_META_KEY] ??
    server.server.getClientVersion()) as Implementation | undefined;
  return info?.title || info?.name || parentProcessName();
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
  timer.unref?.();
  return () => clearInterval(timer);
}

/** The MCP server for one `bks mcp` process. Every tool goes through `session`, which holds the tokens. */
export function createMcpServer(
  session: McpSession,
  options: CreateMcpServerOptions,
): McpServer {
  const maxRows = options.maxRows ?? DEFAULT_MAX_ROWS;
  const server = new McpServer(
    { name: "beekeeper-studio", title: "Beekeeper Studio", version: options.version },
    {
      instructions: INSTRUCTIONS,
      // stdout carries the protocol, so diagnostics go to stderr
      logger: { warn: (...args: unknown[]) => console.error(...args) },
    },
  );

  function tool<Args>(name: string, spec: Tool<Args>): void {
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
        const stop = keepAlive(
          context,
          options.progressIntervalMs ?? DEFAULT_PROGRESS_INTERVAL_MS,
        );
        try {
          const text = await spec.run(args, {
            signal: context.mcpReq.signal,
            clientName: () => clientName(server, context, options.clientName),
          });
          return { content: [{ type: "text", text }] };
        } catch (error) {
          return errorResult(error, session.socketPath);
        } finally {
          stop();
        }
      },
    );
  }

  const client = session.client;

  tool<Record<string, never>>("list_connections", {
    title: "List connections",
    description:
      "List the database connections open in Beekeeper Studio, and whether this client has access to each. Needs no approval.",
    annotations: READ_ONLY,
    async run(_args, context) {
      return formatConnections(await session.connections(context.signal));
    },
  });

  tool<{ connection?: string }>("request_access", {
    title: "Request access",
    description:
      "Ask the user to approve access to a connection. Other tools ask on their own when they need to; use this to ask ahead of time, or to ask again after the user denied.",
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

  tool<{ connection?: string }>("list_schemas", {
    title: "List schemas",
    description: "List the schemas in the database.",
    properties: { connection: connectionProperty },
    annotations: READ_ONLY,
    async run(args, context) {
      const { value } = await session.run(args.connection, context, (token) =>
        client.getSchemas({ token }, { signal: context.signal }),
      );
      return toMarkdown("schemas", value);
    },
  });

  tool<{ connection?: string; schema?: string; types?: EntityType[] }>(
    "list_entities",
    {
      title: "List tables and other entities",
      description:
        "List the tables, views, materialized views and routines in the database. Pass `types` to list only some of them.",
      properties: {
        connection: connectionProperty,
        schema: { type: "string", description: "Only this schema." },
        types: {
          type: "array",
          items: { type: "string", enum: [...ENTITY_TYPES] },
          uniqueItems: true,
          description: "Only these types. All of them when left out.",
        },
      },
      annotations: READ_ONLY,
      async run(args, context) {
        const { value } = await session.run(args.connection, context, (token) =>
          client.getEntities(
            {
              token,
              schema: args.schema,
              entityTypes: args.types?.length ? args.types : undefined,
            },
            { signal: context.signal },
          ),
        );
        return toMarkdown("entities", rewriteWarnings(value));
      },
    },
  );

  tool<{ connection?: string; name: string; schema?: string }>(
    "describe_table",
    {
      title: "Describe a table",
      description:
        "Describe a table or view: its columns, primary key, indexes, foreign keys, triggers and create script. Views only have columns and the create script.",
      properties: {
        connection: connectionProperty,
        name: {
          type: "string",
          minLength: 1,
          description:
            "Table or view name. Also accepts schema.name when `schema` is left out.",
        },
        schema: { type: "string", description: "Schema of the table." },
      },
      required: ["name"],
      annotations: READ_ONLY,
      async run(args, context) {
        const target = tableTarget(parseTableName(args.name), args.schema);
        const { value } = await session.run(args.connection, context, (token) =>
          client.getTableStructure(
            { token, ...target },
            { signal: context.signal },
          ),
        );
        return toMarkdown("structure", rewriteWarnings(value));
      },
    },
  );

  tool<{ connection?: string; sql: string; max_rows?: number }>("run_query", {
    title: "Run a query",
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
      const { value } = await session.run(args.connection, context, (token) =>
        client.runQuery({ token, sql: args.sql }, { signal: context.signal }),
      );
      return formatQuery(value, args.max_rows ?? maxRows);
    },
  });

  tool<{ connection?: string; sql?: string }>("open_query_tab", {
    title: "Open a query tab",
    description:
      "Open a new query tab in Beekeeper Studio, prefilled with SQL for the user to review and run. The SQL is not run.",
    properties: {
      connection: connectionProperty,
      sql: { type: "string", description: "SQL to put in the tab." },
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: false,
    },
    async run(args, context) {
      const { value } = await session.run(args.connection, context, (token) =>
        client.openTab(
          { token, tab: "query", sql: args.sql },
          { signal: context.signal },
        ),
      );
      return `Opened query tab ${value.tabId} in Beekeeper Studio.`;
    },
  });

  tool<{ connection?: string; tab_id: number }>("switch_tab", {
    title: "Switch tab",
    description:
      "Switch Beekeeper Studio to an open tab, by the id open_query_tab returned.",
    properties: {
      connection: connectionProperty,
      tab_id: { type: "integer", description: "Id of the tab." },
    },
    required: ["tab_id"],
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    async run(args, context) {
      await session.run(args.connection, context, (token) =>
        client.switchTab({ token, tabId: args.tab_id }, { signal: context.signal }),
      );
      return `Switched to tab ${args.tab_id}.`;
    },
  });

  tool<{ connection?: string }>("list_saved_queries", {
    title: "List saved queries",
    description:
      "List the queries saved in Beekeeper Studio, with the start of each one's SQL.",
    properties: { connection: connectionProperty },
    annotations: READ_ONLY,
    async run(args, context) {
      const { value } = await session.run(args.connection, context, (token) =>
        client.getSavedQueries({ token }, { signal: context.signal }),
      );
      return toMarkdown("savedQueries", value);
    },
  });

  tool<{ connection?: string; id: number }>("get_saved_query", {
    title: "Get a saved query",
    description: "Get a saved query, its full SQL included.",
    properties: { connection: connectionProperty, id: savedQueryIdProperty },
    required: ["id"],
    annotations: READ_ONLY,
    async run(args, context) {
      const { value } = await session.run(args.connection, context, (token) =>
        client.getSavedQuery({ token, id: args.id }, { signal: context.signal }),
      );
      return formatSavedQuery(value.savedQuery);
    },
  });

  tool<{ connection?: string; title: string; sql: string }>(
    "create_saved_query",
    {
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
        const { value } = await session.run(args.connection, context, (token) =>
          client.createSavedQuery(
            { token, title: args.title, text: args.sql },
            { signal: context.signal },
          ),
        );
        return `Saved query ${value.savedQuery.id} "${value.savedQuery.title}" was created.`;
      },
    },
  );

  tool<{ connection?: string; id: number; title?: string; sql?: string }>(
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
        await session.run(args.connection, context, (token) =>
          client.updateSavedQuery(
            { token, id: args.id, title: args.title, text: args.sql },
            { signal: context.signal },
          ),
        );
        return `Saved query ${args.id} was updated.`;
      },
    },
  );

  return server;
}

export interface RunMcpServerOptions extends CreateMcpServerOptions {
  socketPath?: string;
  /** Connection to use when a tool call names none. */
  connection?: string;
  approvalWaitMs?: number;
  /** Stops the server, as closing stdin does. */
  signal?: AbortSignal;
  stdin?: Readable;
  stdout?: Writable;
  stderr?: Writable;
}

/**
 * Resolves once stdin ends, `signal` aborts, or the process is asked to
 * terminate. MCP clients close stdin to stop a server and send SIGTERM if it
 * is still running a moment later.
 */
function untilClosed(stdin: Readable, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const done = () => {
      process.off("SIGTERM", done);
      resolve();
    };
    stdin.once("end", done);
    stdin.once("close", done);
    signal?.addEventListener("abort", done, { once: true });
    process.once("SIGTERM", done);
  });
}

/**
 * `bks mcp`: serves MCP over stdin and stdout until the client closes stdin.
 * On the way out, cancels the approval requests still open and revokes every
 * token, so the app doesn't list the client as approved any more.
 */
export async function runMcpServer(options: RunMcpServerOptions): Promise<void> {
  const stdin = options.stdin ?? process.stdin;
  const stdout = options.stdout ?? process.stdout;
  const stderr = options.stderr ?? process.stderr;
  const session = new McpSession({
    client: new Client({ socketPath: options.socketPath }),
    connection: options.connection,
    approvalWaitMs: options.approvalWaitMs,
  });
  const handle = serveStdio(() => createMcpServer(session, options), {
    transport: new StdioServerTransport(stdin, stdout),
    onerror: (error) => stderr.write(`bks mcp: ${error.message}\n`),
  });
  await untilClosed(stdin, options.signal);
  await session.dispose();
  await handle.close();
  // Stop reading, so an open stdin doesn't keep the process alive.
  stdin.pause();
}
