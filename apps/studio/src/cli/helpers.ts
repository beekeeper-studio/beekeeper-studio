import os from "os";
import fs from "fs";
import path from "path";
import { text } from "stream/consumers";
import * as childProcess from "child_process";
import {
  CommandUnknownOpts,
  InvalidArgumentError,
  Option,
} from "@commander-js/extra-typings";
import {
  CancelError,
  EntityType,
  ErrorPayload,
  isCliError,
} from "@beekeeperstudio/rpc";

export const ENTITY_TYPE_ALIASES = {
  table: "table",
  tables: "table",
  view: "view",
  views: "view",
  "materialized-view": "materialized-view",
  "materialized-views": "materialized-view",
  materialized_view: "materialized-view",
  matview: "materialized-view",
  matviews: "materialized-view",
  routine: "routine",
  routines: "routine",
  function: "routine",
  functions: "routine",
  procedure: "routine",
  procedures: "routine",
} as const satisfies Record<string, EntityType>;

export type EntityTypeAlias = keyof typeof ENTITY_TYPE_ALIASES;

export function entityType(
  value: string,
  previous: EntityType[] | undefined,
): EntityType[] {
  if (!Object.hasOwn(ENTITY_TYPE_ALIASES, value)) {
    const choices = Object.keys(ENTITY_TYPE_ALIASES).join(", ");
    throw new InvalidArgumentError(`Allowed choices are ${choices}.`);
  }
  const type = ENTITY_TYPE_ALIASES[value as EntityTypeAlias];
  const types = previous ?? [];
  if (types.includes(type)) {
    return types;
  }
  return [...types, type];
}

export function savedQueryId(value: string): number {
  const id = Number(value);
  if (!Number.isInteger(id) || id < 1) {
    throw new InvalidArgumentError("Expected the id of a saved query.");
  }
  return id;
}

export function positiveInteger(value: string): number {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1) {
    throw new InvalidArgumentError("Expected a whole number above 0.");
  }
  return number;
}

export function singleValue(
  value: string,
  previous: string | undefined,
): string {
  if (previous !== undefined) {
    throw new InvalidArgumentError("Given more than once.");
  }
  const text = value.trim();
  if (!text) {
    throw new InvalidArgumentError("Needs a value.");
  }
  return text;
}

const formats = ["json", "md"] as const;

export type CliOutputFormat = (typeof formats)[number];

export const formatOption = new Option("-f, --format <format>", "Output format")
  .choices(formats)
  .default("json");

export const connectionOption = new Option(
  "-c, --connection <name>",
  "Which open connection to use, by name or id. Optional if only one is open.",
).argParser(singleValue);

export const tokenOption = new Option(
  "-t, --token <token>",
  "Token printed by request-access",
).argParser(singleValue);

export const schemaOption = new Option(
  "-s, --schema <schema>",
  "Only this schema",
).argParser(singleValue);

export const fileOption = new Option(
  "--file <path>",
  "Read the SQL from a file",
).argParser(singleValue);

type ErrnoCode = keyof typeof os.constants.errno;

const READ_ERRORS: Partial<Record<ErrnoCode, string>> = {
  ENOENT: "no such file",
  EISDIR: "it is a directory",
  EACCES: "permission denied",
};

async function readSqlFile(
  command: CommandUnknownOpts,
  file: string,
): Promise<string> {
  try {
    return await fs.promises.readFile(path.resolve(file), "utf8");
  } catch (error) {
    const { code, message } = error as NodeJS.ErrnoException;
    return failRuntime(
      command,
      `error: cannot read ${file}: ${READ_ERRORS[code as ErrnoCode] ?? message}`,
    );
  }
}

/**
 * The SQL from `[sql...]` words, `--file`, or stdin when the words are `-`.
 * Returns undefined when nothing was given and it is not required.
 */
export async function readSql(
  command: CommandUnknownOpts,
  words: string[],
  file: string | undefined,
  { required }: { required: boolean },
): Promise<string | undefined> {
  let sql = words.join(" ").trim();
  if (file && sql) {
    command.error("error: pass either SQL text or --file, not both.");
  }
  if (!file && !sql) {
    if (!required) {
      return undefined;
    }
    command.error(
      `error: ${command.name()} needs SQL text, --file <path>, or - to read stdin.`,
    );
  }
  if (file) {
    sql = await readSqlFile(command, file);
  } else if (sql === "-") {
    sql = await text(process.stdin);
  }
  if (!sql.trim()) {
    command.error("error: no SQL to run, the input was empty.");
  }
  return sql;
}

interface TableName {
  /** The argument exactly as given. */
  text: string;
  name: string;
  schema?: string;
}

/** Splits a `<name>` argument given as `schema.name`. */
export function parseTableName(text: string): TableName {
  const parts = text.split(".");
  if (parts.length === 2 && parts[0] && parts[1]) {
    return { text, schema: parts[0], name: parts[1] };
  }
  return { text, name: text };
}

/** With `--schema`, a dotted name is a name that contains a dot, not `schema.name`. */
export function tableTarget(
  table: TableName,
  schema: string | undefined,
): {
  name: string;
  schema?: string;
} {
  if (schema) {
    return { name: table.text, schema };
  }
  return { name: table.name, schema: table.schema };
}

export function notRunningMessage(socketPath: string): string {
  return [
    "Error (NOT_RUNNING): Beekeeper Studio is not running (or is still starting up).",
    `The CLI talks to the running desktop app through ${socketPath}, and nothing is listening there.`,
    "Start Beekeeper Studio, connect to a database, then run the command again.",
    "If the app is running, it may use another data directory: pass its socket with --socket or the BKS_CLI_SOCKET environment variable.",
  ].join("\n");
}

export function formatErrorPayload(error: ErrorPayload): string {
  const lines = [`Error (${error.code}): ${error.message}`];
  if (error.hint) {
    lines.push(error.hint);
  }
  const connections = (error.details as any)?.connections;
  if (Array.isArray(connections) && connections.length > 0) {
    lines.push("Open connections:");
    for (const c of connections) {
      const flags = [c.readOnlyMode ? "read only" : null]
        .filter(Boolean)
        .join(", ");
      lines.push(`  - ${c.name} [${c.connectionType}] id=${c.id} (${flags})`);
    }
  }
  return lines.join("\n");
}

/** Runs `request` and prints the text it returns, or the error it failed with. */
/** Fails without the usage hint, for errors that aren't about how the command was typed. */
export function failRuntime(
  command: CommandUnknownOpts,
  message: string,
  options?: { exitCode?: number },
): never {
  command.showHelpAfterError(false);
  return command.error(message, options);
}

export async function send(
  command: CommandUnknownOpts,
  request: () => Promise<unknown>,
): Promise<void> {
  let output: unknown;
  try {
    output = await request();
  } catch (error) {
    if (isCliError(error)) {
      const payload = error.toPayload();
      if (payload.code === "USAGE") {
        command.error(formatErrorPayload(payload));
      }
      failRuntime(command, formatErrorPayload(payload));
    }
    if (error instanceof CancelError) {
      // 130 is what shells report for a command stopped with Ctrl+C
      failRuntime(command, `error: ${error.message}`, { exitCode: 130 });
    }
    throw error;
  }
  if (typeof output === "string") {
    command.configureOutput().writeOut(output + "\n");
  } else if (output !== undefined) {
    const json = JSON.stringify(output);
    command.configureOutput().writeOut(json + "\n");
  }
}

/** Used as a fallback when --client-name is not passed. */
export function parentProcessName(): string {
  try {
    if (process.platform === "win32") {
      const name = childProcess.execFileSync(
        "powershell.exe",
        [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          `(Get-Process -Id ${process.ppid}).ProcessName`,
        ],
        { encoding: "utf8", timeout: 5000, windowsHide: true },
      );
      return name.trim() || "Unknown client";
    }
    const name = childProcess.execFileSync(
      "ps",
      ["-o", "comm=", "-p", String(process.ppid)],
      { encoding: "utf8", timeout: 1000 },
    );
    return path.basename(name.trim()) || "Unknown client";
  } catch {
    return "Unknown client";
  }
}
