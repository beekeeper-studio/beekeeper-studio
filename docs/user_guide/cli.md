---
title: CLI / MCP
summary: "Inspect the database that is open in Beekeeper Studio from a terminal, a script, or an AI agent, with the bks command or over MCP."
icon: material/console
---

`bks` is a command line tool that ships with Beekeeper Studio. It runs commands against a connection that is already open in the app. Each client that uses it is approved separately, with granular access control over what it may read and run.

It's a good fit for scripts and AI agents: they can inspect a schema or check some data without being given database credentials. Agents that support the [Model Context Protocol](https://modelcontextprotocol.io) can use it as an MCP server, see [Using it as an MCP server](#using-it-as-an-mcp-server).

!!! note "`bks` doesn't connect to databases or start the app. It doesn't work when the app is closed or disconnected."

```text
$ bks help
Usage: bks [options] [command]

Runs commands against a database connection that is already open in the
Beekeeper Studio desktop app. A client has to be approved first: run
request-access, then pass the token it prints to each command with --token.

Options:
  -v, --version                 Output the version number
  -S, --socket <path>           Socket the app listens on. Defaults to the app's
                                socket. (env: BKS_CLI_SOCKET)
  -h, --help                    display help for command

Commands:
  request-access|r [options]    Ask for access to a connection. Opens a dialog
                                in the app and waits until it is answered
  revoke <token>                Revoke a token. Commands sent with it fail from
                                then on
  connections [options]         List the connections currently open in the app
  schemas [options]             List the schemas in the connected database
  tables [options]              List the tables
  views [options]               List the views
  materialized-views [options]  List the materialized views
  routines [options]            List the functions and procedures
  columns [options] <name>      Columns of a table or view
  keys [options] <name>         Primary key and foreign keys of a table
  indexes [options] <name>      Indexes of a table
  triggers [options] <name>     Triggers of a table
  query [options] [sql...]      Run SQL and print the results, at most 20,000
                                rows per result. Runs only the statement types
                                the client was approved for
  tab                           List, focus and close the tabs open in the app
  query-tab                     Open, read, change and run query tabs
  query-tab-result              Read and select the result shown in a query tab
  table-tab                     Open, read and select the rows of table tabs
  structure-tab                 Open structure tabs
  saved-query                   Read and write the queries saved in the app
  mcp                           Connect an AI agent over the Model Context
                                Protocol, on stdin and stdout. Keeps running
                                while the app is closed
  help [command]                display help for command
```

## Get Started

### Install

`bks` is installed with the app. Find how you installed it below:

#### Linux (deb, rpm) and Windows

Nothing to set up. Open a new terminal and run this to check that it works:

```bash
bks -v
```

#### Linux AppImage

The AppImage doesn't put `bks` on your `PATH`. Pass `bks` to the AppImage instead, followed by the command:

```bash
./Beekeeper-Studio-*.AppImage bks -v
```

#### macOS

`bks` isn't added to your `PATH`. Run it by its full path inside the app:

```bash
"/Applications/Beekeeper Studio.app/Contents/Resources/bin/bks" -v
```

To run it as plain `bks`, add `/Applications/Beekeeper Studio.app/Contents/Resources/bin` to your `PATH`.

#### Windows portable

`bks` isn't available in the portable build. Please use the Windows installer instead.

### Approving clients

A client has to be approved before it can use a connection.

```bash
bks request-access
# or specify the connection if your app is connected to multiple connections
bks request-access --connection "Local Postgres"
```

Once approved, it prints a token. Pass it with `--token` to every later command:

```bash
bks tables --token bks_3f9a...
```

![The Review Request page on the MCP / CLI page, with its preset and options](../assets/images/cli-review-request.png)

The request shows the client's name and a preset to start from:

- **Read only**: reads the metadata and row data.
- **Schema only**: reads the metadata, and writes SQL in query tabs for you to run.
- **Full access**: reads, writes and runs any statement.
- **Custom**: granular access control over each option.

The options below the preset show what it allows. Changing one switches to **Custom**. Each option is a checkbox, or for **Run custom queries**, **Allow**, **Always ask** or **Deny**. Search filters the options, and **Allow?** toggles them all:

| Option | Covers |
|---|---|
| **Schema** | |
| List schemas | Schema names |
| List tables | Table names |
| List views | View names |
| List materialized views | Materialized view names |
| List routines | Function and procedure names |
| Read columns | Column names and types |
| Read keys | Primary key and foreign keys |
| Read indexes | |
| Read triggers | |
| **Run custom queries** | |
| Listing | `SELECT`, `SHOW` |
| Explain and describe | `EXPLAIN`, `DESCRIBE`. `EXPLAIN ANALYZE` runs the query, so it also needs that query's own type |
| Modification | `INSERT`, `UPDATE`, `DELETE`, `CREATE`, `ALTER`, `DROP` |
| Anonymous blocks | Procedural code, e.g. `DO` or `BEGIN ... END` |
| Unknown | Statements not covered above |
| **Saved queries** | |
| List | Titles and excerpts |
| Read | Full SQL of one saved query |
| Create | |
| Edit | |
| Delete | |
| **Tabs** | |
| List | Titles and types of the open tabs |
| Read | `query-tab get`. SQL of a query tab |
| Open query tab | `query-tab create` |
| Open table tab | `table-tab create` |
| Open table structure tab | `structure-tab create` |
| Open saved query tab | `query-tab create --saved-query` |
| Edit query tab | `query-tab update` |
| Run query tab | `query-tab run`. The results are shown in the app, not sent to the client. The SQL also needs the **Run custom queries** options |
| Focus tab | `tab focus` |
| Close | |
| **Query Tab Results** | |
| Read | `query-tab-result get`. The result shown in a query tab, or the cells selected in it |
| Select | `query-tab-result select`. Replaces your selection in a query tab's result |
| **Table Tab** | |
| Read | `table-tab get`. The rows a table tab shows, or the cells selected in them |
| Select | `table-tab select`. Replaces your selection in a table tab |

!!! tip "Always ask"
    With **Always ask**, the app prompts you for each command that uses the option.

    ![The Review request prompt for a query, showing the formatted SQL with Deny, Edit query and Allow](../assets/images/cli-always-ask.png)

Disconnecting or closing the app revokes the client's access, so the client has to ask again next time.

You can **revoke** a client manually on the **MCP / CLI** page in Settings. Open it with the CLI icon at the bottom of the left sidebar, or with **Settings...** (`Ctrl+,`, or `Cmd+,` on macOS).

![The CLI icon at the bottom of the left sidebar, which opens the MCP / CLI page](../assets/images/cli-sidebar-icon.png)

![CLI with an approved client and its Revoke button](../assets/images/cli-clients-revoke.png)

To change the permission, revoke the client and run `request-access` again.

## Global Options

| Option | Description |
| ------ | ------- |
| `-S, --socket <path>` | Socket the app listens on. Defaults to `BKS_CLI_SOCKET` or the app's socket |
| `-h, --help` | Prints usage |

## Commands

Every command except `connections`, `request-access` and `revoke` takes `-t, --token <token>`, the token printed by `request-access`.

### `connections`

Lists the connections open in the app, with each one's id, name and database type. Use the name or id with `request-access --connection`. Doesn't need approval.

```bash
bks connections
```

| Option | Description |
| ------ | ----------- |
| `-f, --format <format>` | `json` (default; the result as one line of JSON) or `md` (markdown) |

### `schemas`

Lists the schemas in the connected database.

```bash
bks schemas [options]
```

| Option | Description |
| ------ | ----------- |
| `-f, --format <format>` | `json` (default; the result as one line of JSON) or `md` (markdown) |

### `tables`

Lists the tables in the connected database.

```bash
bks tables [options]
```

| Option | Description |
| ------ | ----------- |
| `-s, --schema <schema>` | Limit to one schema |
| `-f, --format <format>` | `json` (default; the result as one line of JSON) or `md` (markdown) |

### `views`

Lists the views.

```bash
bks views [options]
```

| Option | Description |
| ------ | ----------- |
| `-s, --schema <schema>` | Limit to one schema |
| `-f, --format <format>` | `json` (default; the result as one line of JSON) or `md` (markdown) |

### `materialized-views`

Lists the materialized views.

```bash
bks materialized-views [options]
```

| Option | Description |
| ------ | ----------- |
| `-s, --schema <schema>` | Limit to one schema |
| `-f, --format <format>` | `json` (default; the result as one line of JSON) or `md` (markdown) |

### `routines`

Lists the functions and procedures, with their routine type and return type.

```bash
bks routines [options]
```

| Option | Description |
| ------ | ----------- |
| `-s, --schema <schema>` | Limit to one schema |
| `-f, --format <format>` | `json` (default; the result as one line of JSON) or `md` (markdown) |

### `columns`

Lists the columns of a table, view or materialized view.

```bash
bks columns <name> [options]
```

| Option | Description |
| ------ | ----------- |
| `-s, --schema <schema>` | Limit to one schema. `<name>` also accepts `schema.table` |
| `-f, --format <format>` | `json` (default; the result as one line of JSON) or `md` (markdown) |

### `keys`

Lists the primary key and foreign keys of a table. Empty for views.

```bash
bks keys <name> [options]
```

| Option | Description |
| ------ | ----------- |
| `-s, --schema <schema>` | Limit to one schema. `<name>` also accepts `schema.table` |
| `-f, --format <format>` | `json` (default; the result as one line of JSON) or `md` (markdown) |

### `indexes`

Lists the indexes of a table. Empty for views.

```bash
bks indexes <name> [options]
```

| Option | Description |
| ------ | ----------- |
| `-s, --schema <schema>` | Limit to one schema. `<name>` also accepts `schema.table` |
| `-f, --format <format>` | `json` (default; the result as one line of JSON) or `md` (markdown) |

### `triggers`

Lists the triggers of a table. Empty for views.

```bash
bks triggers <name> [options]
```

| Option | Description |
| ------ | ----------- |
| `-s, --schema <schema>` | Limit to one schema. `<name>` also accepts `schema.table` |
| `-f, --format <format>` | `json` (default; the result as one line of JSON) or `md` (markdown) |

### `query`

Runs SQL and prints the results. Every statement has to be a type the client was approved for (see [Approving clients](#approving-clients)); otherwise nothing runs and the command fails with `NOT_PERMITTED`. On a connection in read only mode, writes fail with `READ_ONLY`. Each result is capped at 20,000 rows.

Pass the SQL as an argument, with `--file`, or as `-` to read stdin.

```bash
bks query <sql> [options]
```

| Option | Description |
| ------ | ----------- |
| `--file <path>` | Read SQL from a file. Pass `-` as the SQL to read stdin |
| `-f, --format <format>` | `json` (default; the result as one line of JSON) or `md` (markdown) |

### `tab`

Lists, focuses and closes the tabs open in the app. Each subcommand needs its own permission, named below. Tab ids come from `tab list` or from the `{ "tabId": ... }` that a `create` subcommand prints. On a connection that isn't saved, tab ids are negative.

```bash
bks tab list [options]
bks tab focus <id> [options]
bks tab close <id> [options]
```

| Subcommand | What it does | Permission |
| ---------- | ------------ | ---------- |
| `list` | Prints each open tab's id, type, title, and whether it is active or unsaved | **Tabs › List** |
| `focus` | Switches the app to an open tab | **Tabs › Focus tab** |
| `close` | Closes a tab. With unsaved changes, the app asks first, and `closed` is `false` if the tab is kept | **Tabs › Close** |

| Option | Description |
| ------ | ----------- |
| `-f, --format <format>` | `list`: `json` (default) or `md` (markdown) |

### `query-tab`

Opens, reads, changes and runs query tabs.

```bash
bks query-tab create [sql] [--saved-query <id>] [options]
bks query-tab get <id> [options]
bks query-tab update <id> [sql] [options]
bks query-tab run <id> [options]
```

| Subcommand | What it does | Permission |
| ---------- | ------------ | ---------- |
| `create` | Opens a query tab, prefilled with the SQL or a saved query. The SQL is not run. Also available as `open` | **Tabs › Open query tab**, or **Tabs › Open saved query tab** with `--saved-query` |
| `get` | Prints a query tab, with the SQL in its editor | **Tabs › Read** |
| `update` | Replaces the SQL in a query tab's editor. The SQL is not run or saved | **Tabs › Edit query tab** |
| `run` | Runs a query tab in the app (see below) | **Tabs › Run query tab** |

| Option | Description |
| ------ | ----------- |
| `--file <path>` | `create` and `update`: read SQL from a file. Pass `-` as the SQL to read stdin |
| `--saved-query <id>` | `create`: open this saved query instead of new SQL |

#### Running a query tab

`query-tab run` runs the tab's SQL in the app, so the results show up there for you. The client only gets back how the run went, never the rows:

```json
{ "tabId": 3, "status": "succeeded", "resultCount": 1 }
```

The tab doesn't have to be the active one: it runs in the background and the app stays on the tab you are looking at.

`status` is `succeeded`, `failed` (with `error`), or `needs-input` when the SQL has parameters and the app asks you for their values. Besides **Tabs › Run query tab**, the SQL has to pass the same **Run custom queries** options as [`query`](#query); with **Always ask**, you review the SQL first.

### `query-tab-result`

Reads and selects the result shown in a query tab.

```bash
bks query-tab-result get <id> [--selected | --all] [options]
bks query-tab-result select <id> --rows <from:to> [--columns <names>] [options]
```

| Subcommand | What it does | Permission |
| ---------- | ------------ | ---------- |
| `get` | Prints the shown result, or only the selected cells | **Query Tab Results › Read** |
| `select` | Selects cells in the shown result, in place of the current selection, and prints them | **Query Tab Results › Select** |

`get` prints the shown result as one range with every column and row. With `--selected`, it prints only the cells you selected, so you can point an agent at part of a result. Each selected range (drag, Shift+click, or Ctrl+click for another range) is one entry, with the column titles and one array of values per row:

```json
{ "tabId": 3, "resultIndex": 0, "ranges": [{ "columns": ["name", "email"], "rows": [["Andy", "andy@x"], ["Bob", "b@x"]] }] }
```

`ranges` is empty when the tab has no results, or with `--selected` when nothing is selected.

`select` lets an agent point you at part of a result. It prints the cells it selected, in the same shape as `get --selected`.

| Option | Description |
| ------ | ----------- |
| `--selected` | `get`: only the selected cells |
| `--all` | `get`: the whole shown result (default) |
| `--rows <from:to>` | `select`: rows by position, counting from 1, e.g. `1:20`, or one row, e.g. `5` |
| `--columns <names>` | `select`: comma-separated column names. The selection spans from the first to the last. Every column when left out |

### `table-tab`

Opens table tabs and reads and selects the rows they show.

```bash
bks table-tab create <name> [--where <condition> | --filters <json>] [options]
bks table-tab get <id> [--selected | --all] [options]
bks table-tab select <id> --rows <from:to> [--columns <names>] [options]
```

| Subcommand | What it does | Permission |
| ---------- | ------------ | ---------- |
| `create` | Opens the data of a table or view, optionally filtered. Also available as `open` | **Tabs › Open table tab** |
| `get` | Prints the columns and rows the tab shows, or only the selected cells | **Table Tab › Read** |
| `select` | Selects cells in the rows the tab shows, in place of the current selection, and prints them | **Table Tab › Select** |

`create` takes the same `<name>` and `--schema` as [`columns`](#columns). If a tab for that table is already open, the app switches to it instead of opening another one.

`get` and `select` print `{ "tabId": 2, "ranges": [...] }`, in the same shape as [`query-tab-result`](#query-tab-result). `get` returns only the rows loaded in the tab, not the whole table.

#### Filtering a table tab

`create` fills the tab's filter builder in one of two ways:

- `--where <condition>`: a raw condition, as typed in the filter's raw mode, e.g. `--where "total > 100 and status = 'paid'"`.
- `--filters <json>`: a list of filter builder rows. Each row has a `field` (column name), a `type` (`=`, `!=`, `like`, `not like`, `ilike`, `not ilike`, `<`, `<=`, `>`, `>=`, `in`, `not in`, `is`, `is not`), a `value`, and an `op` (`AND` or `OR`, how it joins the row before it; defaults to `AND`). `in` and `not in` take a list of values; `is` and `is not` check for null and take no value.

```bash
bks table-tab create orders --where "total > 100" -t bks_3f9a...
bks table-tab create orders --filters '[{"field":"status","type":"in","value":["paid","shipped"]},{"field":"total","type":">","value":"100"}]' -t bks_3f9a...
```

| Option | Description |
| ------ | ----------- |
| `-s, --schema <schema>` | `create`: the table's schema. `<name>` also accepts `schema.table` |
| `-w, --where <condition>` | `create`: raw filter condition |
| `--filters <json>` | `create`: filter builder rows as JSON |
| `--selected` | `get`: only the selected cells |
| `--all` | `get`: every row shown (default) |
| `--rows <from:to>` | `select`: rows by position, counting from 1, e.g. `1:20`, or one row, e.g. `5` |
| `--columns <names>` | `select`: comma-separated column names. The selection spans from the first to the last. Every column when left out |

### `structure-tab`

Opens the structure of a table or view: columns, indexes, keys and more. Needs **Tabs › Open table structure tab**. Takes the same `<name>` and `--schema` as [`columns`](#columns). If a tab for that table is already open, the app switches to it instead. Also available as `open`.

```bash
bks structure-tab create <name> [options]
```

### `request-access`

Also available as `bks r`. Asks for access to a connection: shows the request in the app and waits for the answer. Prints `{ "token": "..." }`. Pass that token with `--token` to every later command. See [Approving clients](#approving-clients).

```bash
bks request-access [options]
```

| Option | Description |
| ------ | ----------- |
| `-c, --connection <name>` | Connection name or id |
| `-n, --client-name <name>` | Name shown in the approval request. Defaults to "Unknown client" |

### `revoke`

Revokes a token and its approval. Commands sent with it fail with `INVALID_TOKEN` from then on.

```bash
bks revoke <token>
```

### `saved-query`

Reads and writes the queries saved in the app. Under **Saved queries**, `list` needs **List**, `get` needs **Read**, `create` needs **Create**, `update` needs **Edit** and `delete` needs **Delete**.

```bash
bks saved-query list [options]
bks saved-query get <id> [options]
bks saved-query create <title> [sql] [options]
bks saved-query update <id> [sql] [--title <title>] [options]
bks saved-query delete <id> [options]
```

`list` prints each query's id, title and the start of its SQL; `get` prints the full SQL. `create` and `update` take the SQL as an argument, with `--file`, or as `-` to read stdin.

| Option | Description |
| ------ | ----------- |
| `--file <path>` | `create` and `update`: read SQL from a file |
| `--title <title>` | `update`: new title |
| `-f, --format <format>` | `list`: `json` (default) or `md` (markdown) |

### `mcp`

Connects an AI agent over the Model Context Protocol, on stdin and stdout. It takes no `--token` and no other options besides `--socket`. See [Using it as an MCP server](#using-it-as-an-mcp-server).

```bash
bks mcp
```

### `help`

Prints usage for `bks`, or for one command.

```bash
bks help [command]
```

### Choosing a connection

A token is approved for one connection, and every command run with it uses that connection. Pick the connection when requesting access. If only one connection is open, it's used automatically. Otherwise pass `--connection`:

```bash
bks request-access --connection "Local Postgres"
```

### Environment variables

| Variable | Description |
| -------- | ------- |
| `BKS_CLI_SOCKET` | Socket the app listens on, if it's not in the default location |
| `BKS_CLI_DEV` | Set to `1` to talk to a development build |
| `BKS_ELECTRON_BINARY` | Beekeeper Studio executable for the `bks` script, if it's not next to the script |

## Audit log

Every CLI call is logged as two lines of JSON in `cli.log`, one when it starts and one when it ends, next to the app's other logs. It rotates at 10 MB to `cli.old.log`.

| Platform | Location |
| -------- | -------- |
| Linux | `~/.config/beekeeper-studio/logs/cli.log` |
| macOS | `~/Library/Logs/beekeeper-studio/cli.log` |
| Windows | `%APPDATA%\beekeeper-studio\logs\cli.log` |

Both lines record the request. The `ended` line adds a summary of the result, never the data:

```json
{"event":"started","time":"2026-10-30T13:12:40.498Z","requestId":"5f0c2a1e","method":"listTableColumns","clientId":"9f2c41ab07de","clientName":"claude","params":{"name":"users","schema":"public"}}
{"event":"ended","time":"2026-10-30T13:12:40.512Z","requestId":"5f0c2a1e","method":"listTableColumns","clientId":"9f2c41ab07de","clientName":"claude","params":{"name":"users","schema":"public"},"ok":true,"durationMs":14,"result":{"schema":"public","name":"users","entityType":"table","columns":4}}
```

A call refused before it reaches a connection, for example with an invalid token, has only an `ended` line.

!!! note "SQL longer than 10,000 characters is cut in the log."

## Using it with an AI agent

Give your agent Beekeeper Studio instead of a connection string. Agents that support MCP should use [`bks mcp`](#using-it-as-an-mcp-server): access is approved in the app and the agent never handles a token.

For an agent without MCP support, tell it to use the `bks` command, for example:

```text
Use the `bks` command to work with my database through Beekeeper Studio. Run `bks --help` to see the commands, then run `bks request-access -n <your name>` and wait for me to approve it. Pass the token it prints with --token to every later command.
```

## Using it as an MCP server

Agents that use the [Model Context Protocol](https://modelcontextprotocol.io) can run `bks mcp` as an MCP server instead of running `bks` commands. `bks mcp` gives the agent the app's tools and passes each call on to the app. Access is approved in the app, the same as for `bks request-access`, and the agent never sees a token.

Once you approve, `request_access` returns what you allowed: the preset, the tools the agent may call on that connection, and the statement types it may run with `execute_query` and `run_query_tab`. A call outside that fails with `NOT_PERMITTED`.

The **MCP / CLI** page in Settings has the setup for Claude Code and Claude Desktop, with the path to `bks` filled in: click **Set up…** next to **Connect Claude Code**.

### Claude Code

```bash
claude mcp add beekeeper-studio -- bks mcp
```

On macOS, use the full path to `bks`, since it isn't on your `PATH`:

```bash
claude mcp add beekeeper-studio -- "/Applications/Beekeeper Studio.app/Contents/Resources/bin/bks" mcp
```

### Claude Desktop

1. Open Claude Desktop settings (`Ctrl+,`, or `Cmd+,` on macOS).
2. In the sidebar, click **Desktop app**.
3. At the bottom, under **Extensions**, click **Manage**.
4. On the new page, click **Edit config**.
5. Add Beekeeper Studio to `mcpServers` in `claude_desktop_config.json`, then restart Claude Desktop:

```json
{
  "mcpServers": {
    "beekeeper-studio": {
      "command": "/Applications/Beekeeper Studio.app/Contents/Resources/bin/bks",
      "args": ["mcp"]
    }
  }
}
```

Use the full path to `bks` for `command`. Claude Desktop doesn't start it from a terminal, so it may not find `bks` on your `PATH`. The **MCP / CLI** page shows the path for your install.

### Other agents

Most agents take the same JSON: `command` is the path to `bks` and `args` is `["mcp"]`. With the Linux AppImage, `command` is the AppImage and `args` is `["bks", "mcp"]`.

The agent can start `bks mcp` while Beekeeper Studio is closed, and it keeps running when the app quits. The agent sees the tools either way, but a call fails with `NOT_RUNNING` until the app is open again. Access approved before the app quit has to be approved again.

After Beekeeper Studio updates, restart the server in the agent so that `bks mcp` matches the app; in Claude Code, that's **Reconnect** in `/mcp`.

## How it works

`bks` sends one request over a local socket (a named pipe on Windows) that only your user account can open, and prints the reply. `bks mcp` connects when the agent first calls a tool, and keeps that connection open while the app runs. Nothing is exposed on the network and no credentials leave the app.

## How clients are identified and approved

### Finding the client

A client is identified by its token. When you approve a request, the app makes a random token, ties the approval to it and sends it back to `bks request-access`, which prints it. The name in the approval request comes from `--client-name`, or the name of the program that ran `bks`:

```bash
bks request-access -n "My Agent"
bks tables --token bks_3f9a...
```

!!! warning "The name is what `bks` reports, not something the app can check. Anyone who has the token can use the client's access, so keep it private."

### Access per connection

Each token is approved for one connection, until that connection is closed or the token is revoked. To use another connection, run `bks request-access --connection <name>`, approve it, and use the token it prints.

Approval is tied to the token. Every program that passes the same `--token` shares the approval, such as sub-agents your agent starts.

### When approval ends

An approval lasts until one of these happens:

- The connection is closed or reconnected.
- You click **Revoke** next to the client on the **MCP / CLI** page, which ends its approval.
- The client runs `bks revoke <token>`, which does the same.
- The app quits.

### What the token doesn't prove

The app has no way to check who sends a token. Any program running as your user account that has the token can use it. Other user accounts can't open the socket at all. Revoke the client once you're done with it.

!!! warning "Approve only the access that is safe for any program on your account to have, for as long as the connection is open."

## Examples

```bash
# List open connections
bks connections

# Ask for access, then pass the printed token with -t
bks request-access --connection "Local Postgres"

# List tables in the public schema
bks tables --schema public -t bks_3f9a...

# List a table's columns
bks columns public.users -t bks_3f9a...

# Run a query
bks query "select id, email from users limit 10" -t bks_3f9a...

# Run SQL from a file and print it as markdown
bks query --file ./report.sql --format md -t bks_3f9a...

# Read SQL from stdin
echo "select count(*) from orders" | bks query - -t bks_3f9a...

# Open a query tab in the app with this SQL, then run it there
bks query-tab create "select * from orders" -t bks_3f9a...
bks query-tab run 7 -t bks_3f9a...

# Open the orders table, filtered, and the structure of the users table
bks table-tab create orders --where "total > 1000" -t bks_3f9a...
bks structure-tab create users -t bks_3f9a...

# Save a query, then change its SQL
bks saved-query create "Big orders" "select * from orders where total > 1000" -t bks_3f9a...
bks saved-query update 12 "select * from orders where total > 5000" -t bks_3f9a...
bks saved-query delete 12 -t bks_3f9a...
```
