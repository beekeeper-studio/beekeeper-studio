import {
  QUERY_ACCESS_EXECUTION_TYPES,
  MAX_QUERY_ROWS,
  CliError,
  type Access,
  type Permission,
  type QueryAccessKey,
  type BinaryValue,
  type StatementResult,
  type QueryParams,
  type QueryResult,
} from "@beekeeperstudio/rpc";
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
import {
  simpleMcpTool,
  connectionProperty,
  sqlProperty,
} from "../mcp/toolShared";
import { limitQuery } from "../mcp/limitQuery";

/** Rows per statement that execute_query returns when the call doesn't say. */
const DEFAULT_MAX_ROWS = 100;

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


export async function executeQuery(
  params: QueryParams,
  context: CliRequestContext,
): Promise<QueryResult> {
  if (!params.sql || !params.sql.trim()) {
    throw new CliError("USAGE", "No SQL was given to run.");
  }
  const { state } = context;
  const access = context.client.access;
  const allowed = executionTypesWith(access, "allow");
  const asked = executionTypesWith(access, "always-ask");
  // The user's own edit runs without checks, the same as in a query tab.
  let editedSql: string | undefined;
  try {
    const checker = new QueryPermissionChecker(state.connection.dialect, [
      ...allowed,
      ...asked,
    ]);
    checker.assert(params.sql);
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
    checker.assert(params.sql);
  } catch (error) {
    if (!(error instanceof QueryPermissionError)) {
      throw error;
    }
    const needs = error.needs.join(", ");
    const answer = await confirm(
      context,
      `run ${needs} statements`,
      params.sql,
    );
    editedSql = answer.editedSql;
  }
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

export const executeQueryTool = simpleMcpTool({
  name: "execute_query",
  title: "Execute a query",
  description: [
    `Run SQL and return the results, at most \`max_rows\` rows per statement (${DEFAULT_MAX_ROWS} when left out). \`truncated\` is true when there were more.`,
    "Runs only the statement types the user approved for this client; anything else fails with NOT_PERMITTED and nothing runs.",
    "Some statements first wait for the user to confirm them in Beekeeper Studio, where the user can also edit the SQL. The result then shows the SQL that ran.",
  ].join(" "),
  inputSchema: {
    type: "object",
    properties: {
      connection: connectionProperty,
      sql: {
        ...sqlProperty,
        description: "SQL to run. May hold several statements.",
      },
      max_rows: {
        type: "integer",
        minimum: 1,
        maximum: MAX_QUERY_ROWS,
        description: `Rows to return per statement. ${DEFAULT_MAX_ROWS} when left out.`,
      },
    },
    required: ["sql"],
    additionalProperties: false,
  },
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: false,
    title: "Execute a query",
  },
  handle: async (args, context) =>
    limitQuery(
      await executeQuery(args, context),
      args.max_rows ?? DEFAULT_MAX_ROWS,
    ),
});
