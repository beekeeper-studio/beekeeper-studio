import { markdownTable } from "markdown-table";
import {
  MAX_QUERY_ROWS,
  type QueryResult,
  type SavedQuery,
  type StatementResult,
} from "@beekeeperstudio/rpc";
import { toMarkdown } from "@/cli/markdown";
import type { AccessState, SessionConnection } from "./session";

/** Rows per statement that execute_query returns when the call doesn't say. */
export const DEFAULT_MAX_ROWS = 100;

/** Longest text kept in one cell of a query result. A single large value can fill a model's context on its own. */
export const MAX_CELL_LENGTH = 1_000;

const ACCESS_LABELS: Record<AccessState, string> = {
  approved: "approved",
  waiting: "waiting for the user",
  denied: "denied by the user",
  ended: "ended",
  none: "not requested",
};

function cell(value: unknown): string {
  return String(value ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/\|/g, "\\|")
    .replace(/\r\n|\r|\n/g, " ");
}

export function formatConnections(connections: SessionConnection[]): string {
  if (connections.length === 0) {
    return "No open connections. Ask the user to connect to a database in Beekeeper Studio.";
  }
  return markdownTable([
    ["Name", "Id", "Type", "Default database", "Read only", "Access"],
    ...connections.map((c) =>
      [
        c.name,
        c.id,
        c.connectionType,
        c.defaultDatabase ?? "",
        c.readOnlyMode ? "yes" : "no",
        ACCESS_LABELS[c.access],
      ].map(cell),
    ),
  ]);
}

function shorten(value: unknown): { value: unknown; cut: boolean } {
  if (typeof value === "string" && value.length > MAX_CELL_LENGTH) {
    return {
      value: `${value.slice(0, MAX_CELL_LENGTH)}… (${value.length} characters)`,
      cut: true,
    };
  }
  // binary values arrive as { type: "binary", encoding: "hex", data }
  const data = (value as { data?: unknown })?.data;
  if (typeof data === "string" && data.length > MAX_CELL_LENGTH) {
    return {
      value: {
        ...(value as object),
        data: `${data.slice(0, MAX_CELL_LENGTH)}… (${data.length} hex digits)`,
      },
      cut: true,
    };
  }
  return { value, cut: false };
}

function limitStatement(
  result: StatementResult,
  maxRows: number,
): { result: StatementResult; cut: boolean } {
  let cut = false;
  const rows = result.rows.slice(0, maxRows).map((row) => {
    const out: Record<string, unknown> = {};
    for (const [column, value] of Object.entries(row)) {
      const shortened = shorten(value);
      cut = cut || shortened.cut;
      out[column] = shortened.value;
    }
    return out;
  });
  if (rows.length === result.rows.length) {
    return { result: { ...result, rows }, cut };
  }
  return {
    result: { ...result, rows, rowCount: rows.length, truncated: true },
    cut,
  };
}

/** A query result as markdown, with at most `maxRows` rows per statement. */
export function formatQuery(result: QueryResult, maxRows: number): string {
  let cutCells = false;
  const limited = (result.results || []).map((statement) => {
    const { result: shortened, cut } = limitStatement(statement, maxRows);
    cutCells = cutCells || cut;
    return shortened;
  });
  const lines = [toMarkdown("query", { ...result, results: limited })];
  if (limited.some((statement) => statement.truncated)) {
    lines.push(
      "",
      `Only part of the rows are shown. Narrow the query, or pass a larger \`max_rows\` (at most ${MAX_QUERY_ROWS}).`,
    );
  }
  if (cutCells) {
    lines.push("", `Values longer than ${MAX_CELL_LENGTH} characters are cut.`);
  }
  return lines.join("\n");
}

export function formatSavedQuery(query: SavedQuery): string {
  return [
    `# ${query.title} (id ${query.id})`,
    "",
    "```sql",
    query.text.trimEnd(),
    "```",
  ].join("\n");
}
