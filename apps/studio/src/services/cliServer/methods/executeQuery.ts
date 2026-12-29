import {
  CliError,
  type QueryParams,
  type QueryResult,
} from "@/cli/protocol";
import _ from "lodash";
import { errorMessages } from "@/lib/db/errorMessages";
import type { NgQueryResult } from "@/lib/db/models";
import type { McpTool } from "@/lib/rpc";
import { z } from "zod";
import { connectionProp, tokenProp } from "@/cli/params";
import globals from "@/common/globals";
import type { CliRequestContext } from "../types";
import { toJsonValue } from "../helpers";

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
    `Run SQL and return the results, at most \`max_rows\` rows per statement (${globals.cli.mcp.defaultMaxRows} when left out). \`truncated\` is true when there were more.`,
    "Runs only the statement types the user approved for this client; anything else fails with NOT_PERMITTED and nothing runs.",
    "Some statements first wait for the user to confirm them in Beekeeper Studio, where the user can also edit the SQL. The result then shows the SQL that ran.",
  ].join(" "),
  inputSchema: executeQueryParamsSchema.omit({ token: true }).safeExtend({
    connection: connectionProp.optional(),
    max_rows: z
      .int()
      .min(1)
      .max(globals.cli.maxQueryRows)
      .describe(
        `Rows to return per statement. ${globals.cli.mcp.defaultMaxRows} when left out.`,
      )
      .optional(),
  }),
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: false,
    title: "Execute a query",
  },
};

export async function executeQuery(
  params: QueryParams,
  context: CliRequestContext,
): Promise<QueryResult> {
  const check = context.checkQuery(params.sql);
  if (check.statements.length === 0) {
    throw new CliError("QUERY_FAILED", "Query cannot be empty.");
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
        "The connection is in read only mode, so only statements that read data run. " +
          "Turn read only mode off in the connection settings to allow writes.",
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
