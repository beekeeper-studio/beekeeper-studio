import {
  Argument,
  Command,
  Option,
  OutputConfiguration,
} from "@commander-js/extra-typings";
import {
  connectionOption,
  fileOption,
  formatOption,
  parseTableName,
  readSql,
  schemaOption,
  tokenOption,
  send,
  tableTarget,
  ENTITY_TYPE_ALIASES,
  EntityTypeAlias,
  entityType,
  savedQueryId,
  singleValue,
  formatErrorPayload,
  failRuntime,
  notRunningMessage,
  parentProcessName,
  positiveInteger,
} from "./helpers";
import {
  Client,
  isCliError,
  isConnectError,
  MAX_QUERY_ROWS,
} from "@beekeeperstudio/rpc";
import { toMarkdown } from "./markdown";
import { DEFAULT_MAX_ROWS } from "./mcp/limits";

/**
 * The `bks` program. Each command sends its request to the running app and
 * prints the result; help and usage errors are printed by commander, which
 * then exits the process.
 */
export function createProgram(options: {
  /** Throws error without exiting the process. Useful for testing. */
  preventExit?: boolean;
  /** Where help, errors and command results are written. Defaults to stdout and stderr. */
  output?: OutputConfiguration;
  version: string;
  signal?: AbortSignal;
}): Command {
  const program = new Command("bks")
    .version(options.version, "-v, --version", "Output the version number")
    .description(
      "Runs commands against a database connection that is already open in the Beekeeper Studio desktop app. A client has to be approved first: run request-access, then pass the token it prints to each command with --token.",
    )
    .configureHelp({ showGlobalOptions: true })
    .showHelpAfterError("(add --help for usage)")
    .addOption(
      new Option(
        "-S, --socket <path>",
        "Socket the app listens on. Defaults to the app's socket.",
      ).env("BKS_CLI_SOCKET"),
    )
    // Read by apps/studio/build/bks script to use in dev environment
    .addOption(new Option("--dev").env("BKS_CLI_DEV").hideHelp());

  let client: Client;
  const requestOptions = { signal: options.signal };

  program.hook("preAction", () => {
    client = new Client({ socketPath: program.opts().socket });
    client.on("error", (error) => {
      if (isConnectError(error)) {
        failRuntime(program, notRunningMessage(client.socketPath));
      }
      if (isCliError(error)) {
        failRuntime(program, formatErrorPayload(error.toPayload()));
      }
    });
  });

  if (options.preventExit) {
    program.exitOverride();
  }
  if (options.output) {
    program.configureOutput(options.output);
  }

  // =========== Commands ============

  program
    .command("connections")
    .description("List the connections currently open in the app")
    .addOption(formatOption)
    .action(async (opts, command) => {
      await send(command, async () => {
        const result = await client.getConnections(requestOptions);
        if (opts.format === "md") {
          return toMarkdown("connections", result);
        }
        return result;
      });
    });

  program
    .command("schemas")
    .description("List the schemas in the connected database")
    .addOption(formatOption)
    .addOption(tokenOption)
    .action(async (opts, command) => {
      await send(command, async () => {
        const result = await client.getSchemas(
          { token: opts.token },
          requestOptions,
        );
        if (opts.format === "md") {
          return toMarkdown("schemas", result);
        }
        return result;
      });
    });

  program
    .command("tables")
    .description("List tables (same as entities --type table)")
    .addOption(schemaOption)
    .addOption(formatOption)
    .addOption(tokenOption)
    .action(async (opts, command) => {
      await send(command, async () => {
        const result = await client.getEntities(
          { token: opts.token, schema: opts.schema, entityTypes: ["table"] },
          requestOptions,
        );
        if (opts.format === "md") {
          return toMarkdown("entities", result);
        }
        return result;
      });
    });

  program
    .command("entities")
    .description("List tables, views, materialized views and routines")
    .addOption(schemaOption)
    .addOption(
      new Option("-T, --type <types...>", "Only these types")
        .choices(Object.keys(ENTITY_TYPE_ALIASES) as EntityTypeAlias[])
        .argParser(entityType),
    )
    .addOption(formatOption)
    .addOption(tokenOption)
    .action(async (opts, command) => {
      await send(command, async () => {
        const result = await client.getEntities(
          { token: opts.token, schema: opts.schema, entityTypes: opts.type },
          requestOptions,
        );
        if (opts.format === "md") {
          return toMarkdown("entities", result);
        }
        return result;
      });
    });

  program
    .command("structure")
    .description(
      "Columns, keys, indexes, relations, triggers and DDL of a table or view",
    )
    .addArgument(
      new Argument(
        "<name>",
        "Table or view, optionally as schema.name",
      ).argParser(parseTableName),
    )
    .addOption(schemaOption)
    .addOption(formatOption)
    .addOption(tokenOption)
    .action(async (name, opts, command) => {
      await send(command, async () => {
        const result = await client.getTableStructure(
          { token: opts.token, ...tableTarget(name, opts.schema) },
          requestOptions,
        );
        if (opts.format === "md") {
          return toMarkdown("structure", result);
        }
        return result;
      });
    });

  program
    .command("query")
    .description(
      "Run SQL and print the results, at most 20,000 rows per result. Runs only the statement types the client was approved for",
    )
    .addArgument(
      new Argument("[sql...]", "SQL to run, or - to read it from stdin"),
    )
    .addOption(fileOption)
    .addOption(formatOption)
    .addOption(tokenOption)
    .action(async (words, opts, command) => {
      const sql = await readSql(command, words, opts.file, {
        required: true,
      });
      await send(command, async () => {
        const result = await client.runQuery(
          { token: opts.token, sql: sql as string },
          requestOptions,
        );
        if (opts.format === "md") {
          return toMarkdown("query", result);
        }
        return result;
      });
    });

  const createTab = program
    .command("create-tab")
    .description("Open a new tab and switch to that tab");

  createTab
    .command("query")
    .description(
      "Open a new query tab, prefilled with the SQL. The SQL is not run",
    )
    .addArgument(
      new Argument(
        "[sql...]",
        "SQL to put in the tab, or - to read it from stdin",
      ),
    )
    .addOption(fileOption)
    .addOption(tokenOption)
    .action(async (words, opts, command) => {
      const sql = await readSql(command, words, opts.file, {
        required: false,
      });
      await send(command, () =>
        client.openTab(
          { token: opts.token, tab: "query", sql },
          requestOptions,
        ),
      );
    });

  program
    .command("switch-tab")
    .description("Switch to an open tab")
    .addArgument(new Argument("<id>", "Id of the tab"))
    .addOption(tokenOption)
    .action(async (id, opts, command) => {
      await send(command, () =>
        client.switchTab(
          { token: opts.token, tabId: Number(id) },
          requestOptions,
        ),
      );
    });

  program
    .command("request-access")
    .alias("r")
    .description(
      "Ask for access to a connection. Opens a dialog in the app and waits until it is answered",
    )
    .addOption(connectionOption)
    .addOption(
      new Option(
        "-n, --client-name <name>",
        "Name shown in the approval request. Defaults to the parent process name.",
      ).argParser(singleValue),
    )
    .action(async (opts, command) => {
      await send(command, () =>
        client.requestAccess(
          {
            connection: opts.connection,
            clientName: opts.clientName ?? parentProcessName(),
          },
          requestOptions,
        ),
      );
    });

  program
    .command("revoke")
    .description("Revoke a token. Commands sent with it fail from then on")
    .argument("<token>", "The token to revoke")
    .action(async (token, _opts, command) => {
      await send(command, async () => {
        await client.revoke({ token }, requestOptions);
      });
    });

  const savedQueries = program
    .command("saved-queries")
    .description("Read and write the queries saved in the app");

  savedQueries
    .command("list")
    .description("List the saved queries")
    .addOption(formatOption)
    .addOption(tokenOption)
    .action(async (opts, command) => {
      await send(command, async () => {
        const result = await client.getSavedQueries(
          { token: opts.token },
          requestOptions,
        );
        if (opts.format === "md") {
          return toMarkdown("savedQueries", result);
        }
        return result;
      });
    });

  savedQueries
    .command("get")
    .description("Print a saved query, its SQL included")
    .addArgument(
      new Argument("<id>", "Id of the saved query").argParser(savedQueryId),
    )
    .addOption(tokenOption)
    .action(async (id, opts, command) => {
      await send(command, () =>
        client.getSavedQuery({ token: opts.token, id }, requestOptions),
      );
    });

  savedQueries
    .command("create")
    .description("Save a new query")
    .addArgument(new Argument("<title>", "Title of the saved query"))
    .addArgument(
      new Argument("[sql...]", "SQL to save, or - to read it from stdin"),
    )
    .addOption(fileOption)
    .addOption(tokenOption)
    .action(async (title, words, opts, command) => {
      const sql = await readSql(command, words, opts.file, { required: true });
      await send(command, () =>
        client.createSavedQuery(
          { token: opts.token, title, text: sql as string },
          requestOptions,
        ),
      );
    });

  savedQueries
    .command("update")
    .description("Change the title or the SQL of a saved query")
    .addArgument(
      new Argument("<id>", "Id of the saved query").argParser(savedQueryId),
    )
    .addArgument(
      new Argument("[sql...]", "New SQL, or - to read it from stdin"),
    )
    .addOption(
      new Option("--title <title>", "New title").argParser(singleValue),
    )
    .addOption(fileOption)
    .addOption(tokenOption)
    .action(async (id, words, opts, command) => {
      const sql = await readSql(command, words, opts.file, { required: false });
      if (sql === undefined && opts.title === undefined) {
        command.error("error: pass a new --title, new SQL, or both.");
      }
      await send(command, () =>
        client.updateSavedQuery(
          { token: opts.token, id, title: opts.title, text: sql },
          requestOptions,
        ),
      );
    });

  program
    .command("mcp")
    .description(
      "Run an MCP server on stdin and stdout, for AI agents that use the Model Context Protocol. It asks for access on its own and keeps the tokens",
    )
    .addOption(connectionOption)
    .addOption(
      new Option(
        "-n, --client-name <name>",
        "Name shown in approval requests. Defaults to the name the MCP client reports.",
      ).argParser(singleValue),
    )
    .addOption(
      new Option(
        "--max-rows <count>",
        `Rows per result that run_query returns unless the call asks for more (at most ${MAX_QUERY_ROWS})`,
      )
        .argParser(positiveInteger)
        .default(DEFAULT_MAX_ROWS),
    )
    .action(async (opts) => {
      // Loaded on demand: the MCP SDK would slow down every other command's start.
      const { runMcpServer } = await import("./mcp/server");
      await runMcpServer({
        socketPath: program.opts().socket,
        version: options.version,
        signal: options.signal,
        connection: opts.connection,
        clientName: opts.clientName,
        maxRows: Math.min(opts.maxRows, MAX_QUERY_ROWS),
      });
    });

  return program;
}
