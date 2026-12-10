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
  savedQueryId,
  singleValue,
  formatErrorPayload,
  failRuntime,
  notRunningMessage,
  parentProcessName,
} from "./helpers";
import { Client } from "@beekeeperstudio/rpc";
import { toMarkdown } from "./markdown";
import { pipeMcp } from "./mcp";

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
    client = new Client({
      socketPath: program.opts().socket,
      onConnectError: () => {
        failRuntime(program, notRunningMessage(client.socketPath));
      },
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
        const result = await client.request(
          "listOpenConnections",
          {},
          requestOptions,
        );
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
        const result = await client.request(
          "listSchemas",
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
    .description("List the tables")
    .addOption(schemaOption)
    .addOption(formatOption)
    .addOption(tokenOption)
    .action(async (opts, command) => {
      await send(command, async () => {
        const result = await client.request(
          "listTables",
          { token: opts.token, schema: opts.schema },
          requestOptions,
        );
        if (opts.format === "md") {
          return toMarkdown("tables", result);
        }
        return result;
      });
    });

  program
    .command("views")
    .description("List the views")
    .addOption(schemaOption)
    .addOption(formatOption)
    .addOption(tokenOption)
    .action(async (opts, command) => {
      await send(command, async () => {
        const result = await client.request(
          "listViews",
          { token: opts.token, schema: opts.schema },
          requestOptions,
        );
        if (opts.format === "md") {
          return toMarkdown("views", result);
        }
        return result;
      });
    });

  program
    .command("materialized-views")
    .description("List the materialized views")
    .addOption(schemaOption)
    .addOption(formatOption)
    .addOption(tokenOption)
    .action(async (opts, command) => {
      await send(command, async () => {
        const result = await client.request(
          "listMaterializedViews",
          { token: opts.token, schema: opts.schema },
          requestOptions,
        );
        if (opts.format === "md") {
          return toMarkdown("materializedViews", result);
        }
        return result;
      });
    });

  program
    .command("routines")
    .description("List the functions and procedures")
    .addOption(schemaOption)
    .addOption(formatOption)
    .addOption(tokenOption)
    .action(async (opts, command) => {
      await send(command, async () => {
        const result = await client.request(
          "listRoutines",
          { token: opts.token, schema: opts.schema },
          requestOptions,
        );
        if (opts.format === "md") {
          return toMarkdown("routines", result);
        }
        return result;
      });
    });

  program
    .command("columns")
    .description("Columns of a table or view")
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
        const result = await client.request(
          "listTableColumns",
          { token: opts.token, ...tableTarget(name, opts.schema) },
          requestOptions,
        );
        if (opts.format === "md") {
          return toMarkdown("columns", result);
        }
        return result;
      });
    });

  program
    .command("keys")
    .description("Primary key and foreign keys of a table")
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
        const result = await client.request(
          "getTableKeys",
          { token: opts.token, ...tableTarget(name, opts.schema) },
          requestOptions,
        );
        if (opts.format === "md") {
          return toMarkdown("keys", result);
        }
        return result;
      });
    });

  program
    .command("indexes")
    .description("Indexes of a table")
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
        const result = await client.request(
          "listTableIndexes",
          { token: opts.token, ...tableTarget(name, opts.schema) },
          requestOptions,
        );
        if (opts.format === "md") {
          return toMarkdown("indexes", result);
        }
        return result;
      });
    });

  program
    .command("triggers")
    .description("Triggers of a table")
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
        const result = await client.request(
          "listTableTriggers",
          { token: opts.token, ...tableTarget(name, opts.schema) },
          requestOptions,
        );
        if (opts.format === "md") {
          return toMarkdown("triggers", result);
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
        const result = await client.request(
          "executeQuery",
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
        client.request(
          "openTab",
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
        client.request(
          "switchTab",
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
        client.request(
          "requestAccess",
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
        await client.request("revokeToken", { token }, requestOptions);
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
        const result = await client.request(
          "listSavedQueries",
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
        client.request(
          "getSavedQuery",
          { token: opts.token, id },
          requestOptions,
        ),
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
        client.request(
          "createSavedQuery",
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
        client.request(
          "updateSavedQuery",
          { token: opts.token, id, title: opts.title, text: sql },
          requestOptions,
        ),
      );
    });

  program
    .command("mcp")
    .description(
      "Connect an AI agent over the Model Context Protocol: pipes stdin and stdout to the MCP server in the app, which asks for access itself",
    )
    .action(async (_opts, command) => {
      const end = await pipeMcp({
        socketPath: client.socketPath,
        signal: options.signal,
        onConnectError: client.options.onConnectError,
      });
      if (end === "app") {
        failRuntime(
          command,
          formatErrorPayload({
            code: "APP_CLOSED",
            message: "Beekeeper Studio closed the connection.",
            hint: "Reconnect this MCP server in the agent once Beekeeper Studio is running.",
          }),
        );
      }
    });

  return program;
}
