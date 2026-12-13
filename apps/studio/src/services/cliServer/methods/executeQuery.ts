import {
  CliError,
  type QueryParams,
  type QueryResult,
} from "@/cli/protocol";
import _ from "lodash";
import { errorMessages } from "@/lib/db/clients/utils";
import type { NgQueryResult } from "@/lib/db/models";
import { z } from "zod";
import { tokenProp } from "@/cli/params";
import globals from "@/common/globals";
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

export const executeQueryParamsSchema = z.object({
  token: tokenProp,
  sql: z
    .string()
    .trim()
    .min(1, { error: "No SQL was given to run." })
    .describe("SQL to run. May hold several statements."),
});

export async function executeQuery(
  params: QueryParams,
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

  const types = check.affectedTypes.join(", ");
  if (check.permission === "deny") {
    throw new CliError(
      "NOT_PERMITTED",
      `Denied because it contains ${types} statements.`,
      { details: { statements: check.affected } },
    );
  }

  let editedSql: string | undefined;
  if (check.permission === "always-ask") {
    const answer = await context.state.rendererClient.confirmQuery(
      context.client.name,
      `run ${types} statements`,
      params.sql,
      context.signal,
    );
    // The user's own edit runs without checks, the same as in a query tab.
    editedSql = answer.editedSql;
  }

  const query = await context.state.connection.query(editedSql ?? params.sql);

  const onAbort = () => {
    query
      .cancel()
      .catch((error) =>
        context.log.warn("Could not cancel a CLI query", error),
      );
  };

  context.signal.addEventListener("abort", onAbort, { once: true });

  let results: NgQueryResult[];
  try {
    results = await query.execute();
  } catch (error) {
    const message: string = error?.message ?? String(error);
    if (message === errorMessages.readOnly) {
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
    context.signal.removeEventListener("abort", onAbort);
  }
  return {
    results: (results || []).map((result) => {
      const rows = result.rows || [];
      const fields = result.fields?.length
        ? result.fields
        : Object.keys(rows[0] || {}).map((name) => ({ id: name, name }));
      const mapped = rows
        .slice(0, globals.cli.maxQueryRows)
        .map((row) =>
          fields.map((field, index) =>
            toJsonValue(Array.isArray(row) ? row[index] : row[field.id]),
          ),
        );
      return {
        command: result.command ?? null,
        columns: fields.map((field) => field.name ?? field.id),
        rows: mapped,
        rowCount: mapped.length,
        totalRowCount: result.truncated
          ? (result.totalRowCount ?? rows.length)
          : rows.length,
        truncated: !!result.truncated || rows.length > globals.cli.maxQueryRows,
        maxRows: globals.cli.maxQueryRows,
        affectedRows: result.affectedRows ?? null,
      };
    }),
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
