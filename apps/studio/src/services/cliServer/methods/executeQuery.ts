import {
  CliError,
  type QueryPermission,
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
import { tokenProp } from "@/cli/params";
import globals from "@/common/globals";
import type { CliRequestContext } from "../types";
import type { Dialect, ExecutionType } from "sql-query-identifier";
import type { IdentifyResult } from "sql-query-identifier/lib/defines";
import { safelyIdentify } from "@/lib/db/sql_tools";
import { CHANGE_ACCESS_HINT, confirm } from "../helpers";

const READ_ONLY_HINT =
  "The connection is in read only mode, so only statements that read data run. " +
  "Turn read only mode off in the connection settings to allow writes.";

const log = rawLog.scope("UtilityApi");

interface QueryCheck {
  permission: QueryPermission;
  /** Every statement in the SQL, whatever its own permission. */
  statements: ({ permission: QueryPermission } & IdentifyResult)[];
  /** The statements that led to `permission`. */
  affected: ({ permission: QueryPermission } & IdentifyResult)[];
  /** The execution types of `affected`, without duplicates. */
  affectedTypes: ExecutionType[];
}

/** Decides whether `sql` may run with `access`. */
export function checkQuery(
  sql: string,
  dialect: Dialect,
  access: Record<ExecutionType, QueryPermission>,
): QueryCheck {
  const identified = safelyIdentify(sql, { dialect });
  if (identified.queries.length === 0) {
    return {
      permission: "deny",
      statements: [],
      affected: [],
      affectedTypes: [],
    };
  }

  const statements = identified.queries.map((statement) => ({
    permission: access[statement.executionType] ?? "deny",
    ...statement,
  }));

  const denied = statements.filter((s) => s.permission === "deny");
  if (denied.length > 0) {
    return {
      permission: "deny",
      statements,
      affected: denied,
      affectedTypes: _.uniq(denied.map((s) => s.executionType)),
    };
  }

  const asked = statements.filter((s) => s.permission === "always-ask");
  if (asked.length > 0) {
    return {
      permission: "always-ask",
      statements,
      affected: asked,
      affectedTypes: _.uniq(asked.map((s) => s.executionType)),
    };
  }

  return {
    permission: "allow",
    statements,
    affected: statements,
    affectedTypes: _.uniq(statements.map((s) => s.executionType)),
  };
}

/** Cancelling is best effort: the request is already being abandoned. */
function cancelQuery(query: CancelableQuery): void {
  query
    .cancel()
    .catch((error) => log.warn("Could not cancel a CLI query", error));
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

  const limited = rows.slice(0, globals.cli.maxQueryRows);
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
    truncated: clientTruncated || rows.length > globals.cli.maxQueryRows,
    maxRows: globals.cli.maxQueryRows,
    affectedRows: result.affectedRows ?? null,
  };
}

/**
 * Checks `sql` against the client's query permissions, asking the user for the
 * statement types set to "always-ask". Throws when it may not run.
 */
async function authorizeQuery(
  context: CliRequestContext,
  sql: string,
): Promise<{ editedSql?: string }> {
  const check = checkQuery(sql, context.state.connection.dialect, {
    LISTING: context.client.access.executeQueryListing,
    INFORMATION: context.client.access.executeQueryInformation,
    MODIFICATION: context.client.access.executeQueryModification,
    ANON_BLOCK: context.client.access.executeQueryAnonBlock,
    TRANSACTION: "allow",
    UNKNOWN: context.client.access.executeQueryUnknown,
  });
  if (check.statements.length === 0) {
    throw new CliError("QUERY_FAILED", "Query cannot be empty.");
  }

  const types = check.affectedTypes.join(", ");

  if (check.permission === "deny") {
    throw new CliError(
      "NOT_PERMITTED",
      types === "UNKNOWN"
        ? "The SQL could not be recognised, " +
            "and this client is not allowed to run unrecognised statements " +
            "on this connection."
        : `Not allowed to run ${types} statements on this connection.`,
      {
        hint: CHANGE_ACCESS_HINT,
        details: { statements: check.affected },
      },
    );
  }

  if (check.permission === "always-ask") {
    const answer = await confirm(context, `run ${types} statements`, sql);
    return { editedSql: answer.editedSql };
  }

  return {};
}

export async function executeQuery(
  params: QueryParams,
  context: CliRequestContext,
): Promise<QueryResult> {
  // The user's own edit runs without checks, the same as in a query tab.
  const { editedSql } = await authorizeQuery(context, params.sql);
  const query = await context.state.connection.query(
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
  token: tokenProp,
  sql: z
    .string()
    .trim()
    .min(1, { error: "No SQL was given to run." })
    .describe("SQL to run. May hold several statements."),
});
