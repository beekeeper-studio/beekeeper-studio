---
title: Command Line Interface
summary: "Inspect the database that is open in Beekeeper Studio from a terminal, a script, or an AI coding agent with the bks command."
icon: material/console
---

`bks` is a command line tool that ships with Beekeeper Studio. It runs commands against a connection that is **already open in the app**. Each client that uses it is approved separately, with granular access control over what it may read and run.

It's a good fit for scripts and AI coding agents: they can inspect a schema or check some data without being given database credentials.

!!! note "`bks` doesn't connect to databases or start the app. It doesn't work when the app is closed or disconnected."

```text
$ bks help
Usage: bks [options] [command]

Runs commands against a database connection that is already open in the
Beekeeper Studio desktop app. A client has to be approved first: run
request-access, then pass the token it prints to each command with --token.

Options:
  -v, --version               Output the version number
  -S, --socket <path>         Socket the app listens on. Defaults to the app's
                              socket. (env: BKS_CLI_SOCKET)
  -h, --help                  display help for command

Commands:
  connections [options]       List the connections currently open in the app
  schemas [options]           List the schemas in the connected database
  tables [options]            List the tables
  views [options]             List the views
  materialized-views [options]
                              List the materialized views
  routines [options]          List the functions and procedures
  columns [options] <name>    Columns of a table or view
  keys [options] <name>       Primary key and foreign keys of a table
  indexes [options] <name>    Indexes of a table
  triggers [options] <name>   Triggers of a table
  query [options] [sql...]    Run SQL and print the results, at most 20,000 rows
                              per result. Runs only the statement types the
                              client was approved for
  create-tab                  Open a new tab and switch to that tab
  switch-tab [options] <id>   Switch to an open tab
  request-access|r [options]  Ask for access to a connection. Opens a dialog in
                              the app and waits until it is answered
  revoke <token>              Revoke a token. Commands sent with it fail from
                              then on
  saved-queries               Read and write the queries saved in the app
  mcp                         Connect an AI agent over the Model Context
                              Protocol: pipes stdin and stdout to the MCP server
                              in the app, which asks for access itself
  help [command]              display help for command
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

![The Help menu with Install 'bks' Command in PATH](../assets/images/cli-install-bks-command.png)

Choose **Help > Install 'bks' Command in PATH** to install `bks`, then open a new terminal and run this to check that it works:

```bash
bks -v
```

Choose **Help > Uninstall 'bks' Command from PATH** to uninstall it.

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

![The Review Request page in the CLI config, with the Custom preset expanded](../assets/images/cli-review-request.png)

The request shows the client's name and a preset to start from:

- **Read only**: reads the metadata and row data.
- **Full access**: reads, writes and runs any statement.
- **Custom**: granular access control over each option.

In **Custom**, each option can be **Allow**, **Always ask** or **Deny**:

| Option | Covers |
|---|---|
| List schemas | Schema names |
| List tables | Table names |
| List views | View names |
| List materialized views | Materialized view names |
| List routines | Function and procedure names |
| Read columns | Column names and types |
| Read keys | Primary key and foreign keys |
| Read indexes | |
| Read triggers | |
| Queries: Listing | `SELECT`, `SHOW` |
| Queries: Information | `EXPLAIN` (not `EXPLAIN ANALYZE`), `DESCRIBE` |
| Queries: Modification | `INSERT`, `UPDATE`, `DELETE`, `CREATE`, `ALTER`, `DROP` |
| Queries: Anonymous blocks | Procedural code, e.g. `DO` or `BEGIN ... END` |
| Queries: Unknown | Statements not covered above |
| List saved queries | Titles and excerpts |
| Read saved queries | Full SQL of one saved query |
| Create saved queries | |
| Edit saved queries | |
| Open tabs | |
| Switch tabs | |

!!! tip "Always ask"
    With **Always ask**, the app prompts you for each command that uses the option.

    ![The Review request prompt for a query, showing the formatted SQL with Deny, Edit query and Allow](../assets/images/cli-always-ask.png)

Disconnecting or closing the app revokes the client's access, so the client has to ask again next time.

You can **revoke** a client manually in the CLI config UI.

![The CLI icon at the bottom of the left sidebar, which opens the CLI config](../assets/images/cli-sidebar-icon.png)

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

### `create-tab query`

Opens a query tab, prefilled with the SQL if given. The SQL is not run. Needs the **Open tabs** permission.

```bash
bks create-tab query [sql] [options]
```

| Option | Description |
| ------ | ----------- |
| `--file <path>` | Read SQL from a file. Pass `-` as the SQL to read stdin |

### `switch-tab`

Switches the app to an open tab. Use the id `create-tab` printed. Needs the **Switch tabs** permission.

```bash
bks switch-tab <id> [options]
```


### `request-access`

Also available as `bks r`. Asks for access to a connection: shows the request in the app and waits for the answer. Prints `{ "token": "..." }`. Pass that token with `--token` to every later command. See [Approving clients](#approving-clients).

```bash
bks request-access [options]
```

| Option | Description |
| ------ | ----------- |
| `-c, --connection <name>` | Connection name or id |
| `-n, --client-name <name>` | Name shown in the approval request. Defaults to the parent process name |

### `revoke`

Revokes a token and its approval. Commands sent with it fail with `INVALID_TOKEN` from then on.

```bash
bks revoke <token>
```

### `saved-queries`

Reads and writes the queries saved in the app. `list` needs **List saved queries**, `get` needs **Read saved queries**, `create` needs **Create saved queries** and `update` needs **Edit saved queries**. Saved queries can't be deleted from the CLI.

```bash
bks saved-queries list [options]
bks saved-queries get <id> [options]
bks saved-queries create <title> [sql] [options]
bks saved-queries update <id> [sql] [--title <title>] [options]
```

`list` prints each query's id, title and the start of its SQL; `get` prints the full SQL. `create` and `update` take the SQL as an argument, with `--file`, or as `-` to read stdin.

| Option | Description |
| ------ | ----------- |
| `--file <path>` | `create` and `update`: read SQL from a file |
| `--title <title>` | `update`: new title |
| `-f, --format <format>` | `list`: `json` (default) or `md` (markdown) |

### `mcp`

Connects an AI agent over the Model Context Protocol. It pipes stdin and stdout to the MCP server in the app, so it takes no `--token` and no other options besides `--socket`. See [Using it as an MCP server](#using-it-as-an-mcp-server).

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

Tool calls from [`bks mcp`](#using-it-as-an-mcp-server) are logged the same way, with the method the tool ran and the agent's name.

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

## Using it with an AI coding agent

Give your agent the CLI instead of a connection string. In the CLI config, click **Set up…** next to **Link an AI agent**, then copy the prompt and paste it into your agent:

```text
Use the `bks` command to work with my database through Beekeeper Studio. Run `bks --help` to see the commands, then run `bks r` and wait for me to approve it. Pass the token it prints with --token to every later command.
```

## Using it as an MCP server

Agents that use the [Model Context Protocol](https://modelcontextprotocol.io) can run `bks mcp` as an MCP server instead of running `bks` commands. `bks mcp` passes the agent's messages to the MCP server in the app and its replies back. Access is approved in the app, the same as for `bks request-access`, and the agent never sees a token.

Add it to the agent's MCP servers. For Claude Code:

```bash
claude mcp add beekeeper-studio -- bks mcp
```

For agents configured with JSON:

```json
{
  "mcpServers": {
    "beekeeper-studio": {
      "command": "bks",
      "args": ["mcp"]
    }
  }
}
```

With the Linux AppImage, the command is the AppImage and the arguments are `["bks", "mcp"]`.

Beekeeper Studio has to be running when the agent starts `bks mcp`. If the app quits, `bks mcp` exits and the agent shows the server as failed. Reconnect it once the app is running again; in Claude Code, that's **Reconnect** in `/mcp`.

### Tools

There is a tool for each thing a client can be approved for, and each one runs with the same access checks, confirmations and audit log as the matching `bks` command.

| Tool | Does |
| ---- | ---- |
| `list_open_connections` | Lists the open connections, and whether the agent has access to each. Needs no approval |
| `request_access` | Asks for access to a connection ahead of time, or again after it was denied or revoked |
| `list_schemas` | Same as `bks schemas` |
| `list_tables`, `list_views`, `list_materialized_views`, `list_routines` | Same as `bks tables`, `bks views`, `bks materialized-views` and `bks routines` |
| `list_table_columns`, `get_table_keys`, `list_table_indexes`, `list_table_triggers` | Same as `bks columns`, `bks keys`, `bks indexes` and `bks triggers` |
| `execute_query` | Same as `bks query`, with at most 100 rows per result unless the call asks for more |
| `open_tab` | Same as `bks create-tab query` |
| `switch_tab` | Same as `bks switch-tab` |
| `list_saved_queries`, `get_saved_query`, `create_saved_query`, `update_saved_query` | Same as `bks saved-queries` |

Each tool takes an optional `connection`, a connection name or id. It can be left out when only one connection is open, or only one is approved.

### Approval

The first tool call for a connection shows the request in the app, the same as `bks request-access`. The request names the agent as the MCP client reports itself, and the agent is listed under that name with your other CLI clients. Approving it covers the later calls too.

A call waits up to 30 seconds for the answer. If the request is still open by then, the call returns, and the agent is told to ask you to answer it in the app. The request stays open, and the next call uses the answer.

Once a request is denied, later calls fail without asking again, until the agent calls `request_access`. The same goes for access you revoke in the app, or that ends because the connection closed.

When the agent stops `bks mcp`, the approval requests it left open are closed and its access is revoked.

Long values in query results are cut at 1,000 characters, so one large value doesn't fill the agent's context.

## How it works

`bks` sends one request over a local socket (a named pipe on Windows) that only your user account can open, and prints the reply. `bks mcp` keeps its connection open for as long as the agent runs it. Nothing is exposed on the network and no credentials leave the app.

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
- You click **Revoke** next to the client in the CLI config, which ends its approval.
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

# Open a query tab in the app with this SQL
bks create-tab query "select * from orders" -t bks_3f9a...

# Save a query, then change its SQL
bks saved-queries create "Big orders" "select * from orders where total > 1000" -t bks_3f9a...
bks saved-queries update 12 "select * from orders where total > 5000" -t bks_3f9a...
```
