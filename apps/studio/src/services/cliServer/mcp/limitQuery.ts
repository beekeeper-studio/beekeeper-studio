import type { QueryResult } from "@beekeeperstudio/client";

/** Rows per statement that execute_query returns when the call doesn't say. */
export const DEFAULT_MAX_ROWS = 100;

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
  maxRows = DEFAULT_MAX_ROWS,
): QueryResult {
  return {
    ...result,
    results: (result.results || []).map((statement) => {
      const rows = statement.rows
        .slice(0, maxRows)
        .map((row) =>
          Object.fromEntries(
            Object.entries(row).map(([column, value]) => [
              column,
              shorten(value),
            ]),
          ),
        );
      return {
        ...statement,
        rows,
        rowCount: rows.length,
        truncated: statement.truncated || rows.length < statement.rows.length,
      };
    }),
  };
}
