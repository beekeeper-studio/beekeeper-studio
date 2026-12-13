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
  tabId,
  rowRange,
  columnList,
  filterRows,
  singleValue,
  formatCliError,
  failRuntime,
  notRunningMessage,
} from "./helpers";
import { CliError, Client } from "@beekeeperstudio/client";
import { defaultCliSocketPath } from "@beekeeperstudio/rpc";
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
        const socketPath = program.opts().socket ?? defaultCliSocketPath();
        failRuntime(program, notRunningMessage(socketPath));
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
    .command("request-access")
    .alias("r")
    .description(
      "Ask for access to a connection. Opens a dialog in the app and waits until it is answered",
    )
    .addOption(connectionOption)
    .addOption(
      new Option(
        "-n, --client-name <name>",
        "Name shown in the approval request. Defaults to \"Unknown client\".",
      ).argParser(singleValue),
    )
    .action(async (opts, command) => {
      await send(command, () =>
        client.request(
          "requestAccess",
          {
            connection: opts.connection,
            clientName: opts.clientName,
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

  const tab = program
    .command("tab")
    .description("List, focus and close the tabs open in the app");

  tab
    .command("list")
    .description("List the open tabs")
    .addOption(formatOption)
    .addOption(tokenOption)
    .action(async (opts, command) => {
      await send(command, async () => {
        const result = await client.request(
          "listTabs",
          { token: opts.token },
          requestOptions,
        );
        if (opts.format === "md") {
          return toMarkdown("tabs", result);
        }
        return result;
      });
    });

  tab
    .command("focus")
    .description("Switch the app to an open tab")
    .addArgument(new Argument("<id>", "Id of the tab").argParser(tabId))
    .addOption(tokenOption)
    .action(async (id, opts, command) => {
      await send(command, () =>
        client.request(
          "switchTab",
          { token: opts.token, tabId: id },
          requestOptions,
        ),
      );
    });

  tab
    .command("close")
    .description(
      "Close a tab. With unsaved changes, the app asks the user first",
    )
    .addArgument(new Argument("<id>", "Id of the tab").argParser(tabId))
    .addOption(tokenOption)
    .action(async (id, opts, command) => {
      await send(command, () =>
        client.request("closeTab", { token: opts.token, tabId: id }, requestOptions),
      );
    });

  const queryTab = program
    .command("query-tab")
    .description("Open, read, change and run query tabs");

  queryTab
    .command("create")
    .alias("open")
    .description(
      "Open a new query tab, prefilled with the SQL or a saved query, and switch to it. The SQL is not run. Prints the id of the tab",
    )
    .addArgument(
      new Argument(
        "[sql...]",
        "SQL to put in the tab, or - to read it from stdin",
      ),
    )
    .addOption(fileOption)
    .addOption(
      new Option("--saved-query <id>", "Open this saved query instead")
        .argParser(savedQueryId)
        .conflicts("file"),
    )
    .addOption(tokenOption)
    .action(async (words, opts, command) => {
      if (opts.savedQuery !== undefined) {
        if (words.length) {
          command.error("error: give either SQL or --saved-query, not both");
        }
        await send(command, () =>
          client.request(
            "openSavedQueryTab",
            { token: opts.token, id: opts.savedQuery },
            requestOptions,
          ),
        );
        return;
      }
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

  queryTab
    .command("get")
    .description("Print a query tab, with the SQL in its editor")
    .addArgument(new Argument("<id>", "Id of the tab").argParser(tabId))
    .addOption(tokenOption)
    .action(async (id, opts, command) => {
      await send(command, () =>
        client.request("getTab", { token: opts.token, tabId: id }, requestOptions),
      );
    });

  queryTab
    .command("update")
    .description(
      "Replace the SQL in a query tab's editor. The SQL is not run or saved",
    )
    .addArgument(new Argument("<id>", "Id of the tab").argParser(tabId))
    .addArgument(
      new Argument("[sql...]", "New SQL, or - to read it from stdin"),
    )
    .addOption(fileOption)
    .addOption(tokenOption)
    .action(async (id, words, opts, command) => {
      const sql = await readSql(command, words, opts.file, { required: true });
      await send(command, () =>
        client.request(
          "updateTab",
          { token: opts.token, tabId: id, sql: sql as string },
          requestOptions,
        ),
      );
    });

  queryTab
    .command("run")
    .description(
      "Run the query tab in the app. The results are shown there, not printed; only whether it succeeded is. Runs only the statement types the client was approved for",
    )
    .addArgument(new Argument("<id>", "Id of the tab").argParser(tabId))
    .addOption(tokenOption)
    .action(async (id, opts, command) => {
      await send(command, () =>
        client.request(
          "runQueryTab",
          { token: opts.token, tabId: id },
          requestOptions,
        ),
      );
    });

  const queryTabResult = program
    .command("query-tab-result")
    .description("Read and select the result shown in a query tab");

  queryTabResult
    .command("get")
    .description(
      "Print the result shown in a query tab, or only the cells selected in it",
    )
    .addArgument(new Argument("<id>", "Id of the tab").argParser(tabId))
    .addOption(
      new Option("--selected", "Only the selected cells").conflicts("all"),
    )
    .addOption(new Option("--all", "The whole shown result (default)"))
    .addOption(tokenOption)
    .action(async (id, opts, command) => {
      await send(command, () =>
        client.request(
          "getQueryTabResult",
          { token: opts.token, tabId: id, selected: Boolean(opts.selected) },
          requestOptions,
        ),
      );
    });

  queryTabResult
    .command("select")
    .description(
      "Select cells in the result shown in a query tab, in place of the current selection. Prints the selected cells",
    )
    .addArgument(new Argument("<id>", "Id of the tab").argParser(tabId))
    .addOption(
      new Option("--rows <from:to>", "Rows by position, from 1, e.g. 1:20")
        .argParser(rowRange)
        .makeOptionMandatory(),
    )
    .addOption(
      new Option(
        "--columns <names>",
        "Comma-separated columns. The selection spans from the first to the last. Every column when left out",
      ).argParser(columnList),
    )
    .addOption(tokenOption)
    .action(async (id, opts, command) => {
      await send(command, () =>
        client.request(
          "selectQueryTabResult",
          {
            token: opts.token,
            tabId: id,
            ...opts.rows,
            columns: opts.columns,
          },
          requestOptions,
        ),
      );
    });

  const tableTab = program
    .command("table-tab")
    .description("Open, read and select the rows of table tabs");

  tableTab
    .command("create")
    .alias("open")
    .description(
      "Open the data of a table or view, optionally filtered, and switch to it. Switches to the tab instead when one is already open. Prints the id of the tab",
    )
    .addArgument(
      new Argument(
        "<name>",
        "Table or view, optionally as schema.name",
      ).argParser(parseTableName),
    )
    .addOption(schemaOption)
    .addOption(
      new Option(
        "-w, --where <condition>",
        "Raw filter condition, e.g. \"name like 'A%'\"",
      )
        .argParser(singleValue)
        .conflicts("filters"),
    )
    .addOption(
      new Option(
        "--filters <json>",
        'Filter builder rows as JSON, e.g. \'[{"field":"id","type":">","value":"10"}]\'',
      ).argParser(filterRows),
    )
    .addOption(tokenOption)
    .action(async (name, opts, command) => {
      await send(command, () =>
        client.request(
          "openTableTab",
          {
            token: opts.token,
            ...tableTarget(name, opts.schema),
            filters: opts.where ?? opts.filters,
          },
          requestOptions,
        ),
      );
    });

  tableTab
    .command("get")
    .description(
      "Print the columns and rows a table tab shows, or only the cells selected in them",
    )
    .addArgument(new Argument("<id>", "Id of the tab").argParser(tabId))
    .addOption(
      new Option("--selected", "Only the selected cells").conflicts("all"),
    )
    .addOption(new Option("--all", "Every row shown (default)"))
    .addOption(tokenOption)
    .action(async (id, opts, command) => {
      await send(command, () =>
        client.request(
          "getTableTabData",
          { token: opts.token, tabId: id, selected: Boolean(opts.selected) },
          requestOptions,
        ),
      );
    });

  tableTab
    .command("select")
    .description(
      "Select cells in the rows a table tab shows, in place of the current selection. Prints the selected cells",
    )
    .addArgument(new Argument("<id>", "Id of the tab").argParser(tabId))
    .addOption(
      new Option("--rows <from:to>", "Rows by position, from 1, e.g. 1:20")
        .argParser(rowRange)
        .makeOptionMandatory(),
    )
    .addOption(
      new Option(
        "--columns <names>",
        "Comma-separated columns. The selection spans from the first to the last. Every column when left out",
      ).argParser(columnList),
    )
    .addOption(tokenOption)
    .action(async (id, opts, command) => {
      await send(command, () =>
        client.request(
          "selectTableTabData",
          {
            token: opts.token,
            tabId: id,
            ...opts.rows,
            columns: opts.columns,
          },
          requestOptions,
        ),
      );
    });

  const structureTab = program
    .command("structure-tab")
    .description("Open structure tabs");

  structureTab
    .command("create")
    .alias("open")
    .description(
      "Open the structure of a table or view: columns, indexes, keys and more. Switches to the tab instead when one is already open. Prints the id of the tab",
    )
    .addArgument(
      new Argument(
        "<name>",
        "Table or view, optionally as schema.name",
      ).argParser(parseTableName),
    )
    .addOption(schemaOption)
    .addOption(tokenOption)
    .action(async (name, opts, command) => {
      await send(command, () =>
        client.request(
          "openTableStructureTab",
          { token: opts.token, ...tableTarget(name, opts.schema) },
          requestOptions,
        ),
      );
    });

  const savedQueries = program
    .command("saved-query")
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

  savedQueries
    .command("delete")
    .description("Delete a saved query")
    .addArgument(
      new Argument("<id>", "Id of the saved query").argParser(savedQueryId),
    )
    .addOption(tokenOption)
    .action(async (id, opts, command) => {
      await send(command, () =>
        client.request(
          "deleteSavedQuery",
          { token: opts.token, id },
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
      const socketPath = program.opts().socket ?? defaultCliSocketPath();
      const { endedBy } = await pipeMcp({
        socketPath,
        signal: options.signal,
        onConnectError: () =>
          failRuntime(program, notRunningMessage(socketPath)),
      });
      if (endedBy === "server") {
        failRuntime(
          command,
          formatCliError(
            new CliError("APP_CLOSED", "Beekeeper Studio closed the connection.", {
              hint: "Reconnect this MCP server in the agent once Beekeeper Studio is running.",
            }),
          ),
        );
      }
    });

  return program;
}
