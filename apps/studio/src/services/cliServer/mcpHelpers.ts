import {
  QUERY_ACCESS_EXECUTION_TYPES,
  type Access,
  type OpenConnection,
  type QueryAccessKey,
  type QueryResult,
} from "@beekeeperstudio/client";
import type { ExecutionType } from "sql-query-identifier";
import _ from "lodash";
import globals from "@/common/globals";
import { tools } from "@/cli/mcpTools";
import type { AccessKey } from "./types";

export type AccessPreset = "read-only" | "schema-only" | "full" | "custom";

/** What request_access returns to an MCP client in place of a token: the access the user approved. */
export interface ApprovedAccess {
  connection: Pick<
    OpenConnection,
    "id" | "name" | "connectionType" | "readOnlyMode"
  >;
  /** The preset the access matches, or custom. */
  preset: AccessPreset;
  /** The tools the approval covers. execute_query and run_query_tab also depend on the statement types. */
  tools: { allowed: string[]; denied: string[] };
  /** What execute_query and run_query_tab may run. Each alwaysAsk type waits for the user to confirm the run. */
  statementTypes: {
    allowed: ExecutionType[];
    alwaysAsk: ExecutionType[];
    denied: ExecutionType[];
  };
}

const PRESETS: Record<Exclude<AccessPreset, "custom">, Access> = {
  "read-only": globals.cli.readOnlyAccess,
  "schema-only": globals.cli.schemaOnlyAccess,
  full: globals.cli.fullAccess,
};

/** The preset `access` matches, or custom. */
export function presetOf(access: Access): AccessPreset {
  const names = Object.keys(PRESETS) as (keyof typeof PRESETS)[];
  return names.find((name) => _.isEqual(PRESETS[name], access)) ?? "custom";
}

/** The access the user approved, by tool and statement type, so an agent can plan without probing. */
export function describeAccess(
  connection: OpenConnection,
  access: Access,
): ApprovedAccess {
  const statementTypes: ApprovedAccess["statementTypes"] = {
    allowed: [],
    alwaysAsk: [],
    denied: [],
  };
  const queryKeys = Object.keys(QUERY_ACCESS_EXECUTION_TYPES) as QueryAccessKey[];
  for (const key of queryKeys) {
    const permission = access[key];
    // Anything but allow and always-ask blocks the statement, as QueryPermissionChecker reads it.
    const bucket =
      permission === "allow"
        ? "allowed"
        : permission === "always-ask"
          ? "alwaysAsk"
          : "denied";
    statementTypes[bucket].push(QUERY_ACCESS_EXECUTION_TYPES[key]);
  }

  const toolAccess: ApprovedAccess["tools"] = { allowed: [], denied: [] };
  for (const [method, tool] of Object.entries(tools)) {
    let allowed: boolean;
    if (method === "executeQuery") {
      allowed =
        statementTypes.allowed.length + statementTypes.alwaysAsk.length > 0;
    } else if (method in globals.cli.fullAccess) {
      // Only an explicit deny blocks a call, as authorizeRequest reads it.
      allowed = access[method as AccessKey] !== "deny";
    } else {
      // list_open_connections, request_access and revoke_access need no approval.
      continue;
    }
    (allowed ? toolAccess.allowed : toolAccess.denied).push(tool.name);
  }

  return {
    connection: _.pick(connection, [
      "id",
      "name",
      "connectionType",
      "readOnlyMode",
    ]),
    preset: presetOf(access),
    tools: toolAccess,
    statementTypes,
  };
}

/** Longest text kept in one value of a query result. A single large value can fill a model's context on its own. */
const MAX_VALUE_LENGTH = 1_000;

function shorten(value: unknown): unknown {
  if (typeof value === "string" && value.length > MAX_VALUE_LENGTH) {
    return `${value.slice(0, MAX_VALUE_LENGTH)}… (${value.length} characters)`;
  }
  // binary values arrive as { type: "binary", encoding: "hex", data }
  const data = (value as { data?: unknown })?.data;
  if (typeof data === "string" && data.length > MAX_VALUE_LENGTH) {
    return {
      ...(value as object),
      data: `${data.slice(0, MAX_VALUE_LENGTH)}… (${data.length} hex digits)`,
    };
  }
  return value;
}

/** The result with at most `maxRows` rows per statement, and long values cut. */
export function limitQuery(
  result: QueryResult,
  maxRows = globals.cli.mcp.defaultMaxRows,
): QueryResult {
  return {
    ...result,
    results: (result.results || []).map((statement) => {
      const rows = statement.rows
        .slice(0, maxRows)
        .map((row) => row.map(shorten));
      return {
        ...statement,
        rows,
        rowCount: rows.length,
        truncated: statement.truncated || rows.length < statement.rows.length,
        maxRows: Math.min(maxRows, statement.maxRows),
      };
    }),
  };
}
