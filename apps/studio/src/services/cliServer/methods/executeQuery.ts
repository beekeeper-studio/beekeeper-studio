import {
  CliError,
  QUERY_ACCESS_EXECUTION_TYPES,
  MAX_QUERY_ROWS,
  type Access,
  type Permission,
  type QueryAccessKey,
  type BinaryValue,
  type StatementResult,
  type QueryParams,
  type QueryResult,
} from "@beekeeperstudio/client";
import { z } from "zod";
import _ from "lodash";
import { errorMessages as clientErrorMessages } from "@/lib/db/clients/utils";
import type { CancelableQuery, NgQueryResult } from "@/lib/db/models";
import { uniqueColumnNames } from "@/common/utils";
import rawLog from "@bksLogger";
import type { CliRequestContext } from "../types";
import type { ExecutionType } from "sql-query-identifier";
import {
  QueryPermissionChecker,
  QueryPermissionError,
} from "@/lib/db/sql_tools";
import { CHANGE_ACCESS_HINTS, confirm } from "../helpers";
import type { McpTool } from "@beekeeperstudio/rpc";
import {
  connectionProperty,
} from "../mcp/toolShared";
import { DEFAULT_MAX_ROWS } from "../mcp/limitQuery";

const log = rawLog.scope("UtilityApi");

function logCancelFailure(error: unknown): void {
  log.warn("Could not cancel a CLI query", error);
}

/** Cancelling is best effort: the request is already being abandoned. */
function cancelQuery(query: CancelableQuery): void {
  query.cancel().catch(logCancelFailure);
}

function executionTypesWith(
  access: Access,
  permission: Permission,
): ExecutionType[] {
  const keys = Object.keys(QUERY_ACCESS_EXECUTION_TYPES) as QueryAccessKey[];
  return keys
    .filter((key) => access[key] === permission)
    .map((key) => QUERY_ACCESS_EXECUTION_TYPES[key]);
}

/** JSON would otherwise write a Buffer as an array of bytes. */
export function toJsonValue(value: unknown): unknown {
  if (value instanceof ArrayBuffer) {
    return {
      type: "binary",
      encoding: "hex",
      data: Buffer.from(value).toString("hex"),
    } satisfies BinaryValue;
  }
  if (ArrayBuffer.isView(value)) {
    return {
      type: "binary",
      encoding: "hex",
      data: Buffer.from(
        value.buffer,
        value.byteOffset,
        value.byteLength,
      ).toString("hex"),
    } satisfies BinaryValue;
  }
  return value;
}

function formatQueryResult(result: NgQueryResult): StatementResult {
  const rows = result.rows || [];
  let fields = result.fields || [];
  if (fields.length === 0) {
    fields = Object.keys(rows[0] || {}).map((name) => ({ id: name, name }));
  }
  const columns = uniqueColumnNames(
    fields.map((field) => field.name ?? field.id),
  );

  const limited = rows.slice(0, MAX_QUERY_ROWS);
  const mapped = limited.map((row) => {
    const out: Record<string, unknown> = {};
    fields.forEach((field, index) => {
      const value = Array.isArray(row) ? row[index] : row[field.id];
      out[columns[index]] = toJsonValue(value);
    });
    return out;
  });

  const clientTruncated = !!result.truncated;
  return {
    command: result.command ?? null,
    columns,
    rows: mapped,
    rowCount: mapped.length,
    totalRowCount: clientTruncated
      ? (result.totalRowCount ?? rows.length)
      : rows.length,
    truncated: clientTruncated || rows.length > MAX_QUERY_ROWS,
    maxRows: MAX_QUERY_ROWS,
    affectedRows: result.affectedRows ?? null,
  };
}

/**
 * Checks `sql` against the client's query permissions, asking the user for the
 * statement types set to "always-ask". Throws when it may not run.
 */
export async function authorizeQuery(
  context: CliRequestContext,
  sql: string,
): Promise<{ editedSql?: string }> {
  const { state } = context;
  const access = context.client.access;
  const allowed = executionTypesWith(access, "allow");
  const asked = executionTypesWith(access, "always-ask");
  try {
    const checker = new QueryPermissionChecker(state.connection.dialect, [
      ...allowed,
      ...asked,
    ]);
    checker.assert(sql);
  } catch (error) {
    if (error instanceof QueryPermissionError) {
      // A typo makes a statement unrecognisable, which reads like a permission problem otherwise.
      const unrecognised =
        error.needs.length === 1 && error.needs[0] === "UNKNOWN";
      const message = unrecognised
        ? "The SQL could not be recognised, " +
          "and this client is not allowed to run unrecognised statements " +
          "on this connection."
        : error.message;
      const typoHint = unrecognised
        ? "Check the SQL for typos first. " +
          'If it is correct, it needs the "Queries: Unknown" permission. '
        : "";
      throw new CliError("NOT_PERMITTED", message, {
        hint: typoHint + CHANGE_ACCESS_HINTS.hint,
        mcpHint: typoHint + CHANGE_ACCESS_HINTS.mcpHint,
        details: { statements: error.statements },
      });
    }
    throw error;
  }
  try {
    const checker = new QueryPermissionChecker(
      state.connection.dialect,
      allowed,
    );
    checker.assert(sql);
  } catch (error) {
    if (!(error instanceof QueryPermissionError)) {
      throw error;
    }
    const needs = error.needs.join(", ");
    const answer = await confirm(context, `run ${needs} statements`, sql);
    return { editedSql: answer.editedSql };
  }
  return {};
}

export async function executeQuery(
  params: QueryParams,
  context: CliRequestContext,
): Promise<QueryResult> {
  const { state } = context;
  // The user's own edit runs without checks, the same as in a query tab.
  const { editedSql } = await authorizeQuery(context, params.sql);
  const query = await state.connection.query(
    editedSql ?? params.sql,
    undefined,
  );
  const onAbort = cancelQuery.bind(null, query);
  context.signal?.addEventListener("abort", onAbort, { once: true });
  let results: NgQueryResult[];
  try {
    results = await query.execute();
  } catch (error) {
    const message: string = error?.message ?? String(error);
    if (message === clientErrorMessages.readOnly) {
      throw new CliError(
        "READ_ONLY",
        "This connection is in read only mode, so the statement was rejected.",
        {
          hint:
            "The connection is in read only mode, so only statements that read data run. " +
            "Turn read only mode off in the connection settings to allow writes.",
        },
      );
    }
    const mcpHint = [
      error?.detail && `Detail: ${error.detail}`,
      error?.hint && `Database hint: ${error.hint}`,
      error?.position && `Position: ${error.position}`,
    ]
      .filter(Boolean)
      .join("\n");
    throw new CliError("QUERY_FAILED", message, {
      mcpHint: mcpHint || undefined,
      details: _.omitBy(
        {
          code: error?.code,
          detail: error?.detail,
          hint: error?.hint,
          position: error?.position,
        },
        _.isNil,
      ),
    });
  } finally {
    context.signal?.removeEventListener("abort", onAbort);
  }
  return {
    results: (results || []).map(formatQueryResult),
    editedSql,
  };
}

export const executeQueryParamsSchema = z.object({
  sql: z
    .string()
    .trim()
    .min(1, { error: "No SQL was given to run." })
    .describe("SQL to run. May hold several statements."),
});

export const executeQueryTool: McpTool = {
  name: "execute_query",
  title: "Execute a query",
  description: [
    `Run SQL and return the results, at most \`max_rows\` rows per statement (${DEFAULT_MAX_ROWS} when left out). \`truncated\` is true when there were more.`,
    "Runs only the statement types the user approved for this client; anything else fails with NOT_PERMITTED and nothing runs.",
    "Some statements first wait for the user to confirm them in Beekeeper Studio, where the user can also edit the SQL. The result then shows the SQL that ran.",
  ].join(" "),
  inputSchema: executeQueryParamsSchema
    .safeExtend({
      connection: connectionProperty,
      max_rows: z
        .int()
        .min(1)
        .max(MAX_QUERY_ROWS)
        .describe(
          `Rows to return per statement. ${DEFAULT_MAX_ROWS} when left out.`,
        )
        .optional(),
    })
    .strict(),
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: false,
    title: "Execute a query",
  },
};
