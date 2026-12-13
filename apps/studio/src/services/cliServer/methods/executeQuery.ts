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
import { CHANGE_ACCESS_HINT, confirm } from "../helpers";

const READ_ONLY_HINT =
  "The connection is in read only mode, so only statements that read data run. " +
  "Turn read only mode off in the connection settings to allow writes.";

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
      // JSON would otherwise write a Buffer as an array of bytes.
      if (value instanceof ArrayBuffer) {
        out[columns[index]] = {
          type: "binary",
          encoding: "hex",
          data: Buffer.from(value).toString("hex"),
        } satisfies BinaryValue;
      } else if (ArrayBuffer.isView(value)) {
        out[columns[index]] = {
          type: "binary",
          encoding: "hex",
          data: Buffer.from(
            value.buffer,
            value.byteOffset,
            value.byteLength,
          ).toString("hex"),
        } satisfies BinaryValue;
      } else {
        out[columns[index]] = value;
      }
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
      const hint = unrecognised
        ? "Check the SQL for typos first. " +
          'If it is correct, it needs the "Queries: Unknown" permission. ' +
          CHANGE_ACCESS_HINT
        : CHANGE_ACCESS_HINT;
      throw new CliError("NOT_PERMITTED", message, {
        hint,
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
          hint: READ_ONLY_HINT,
        },
      );
    }
    throw new CliError("QUERY_FAILED", message, {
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
