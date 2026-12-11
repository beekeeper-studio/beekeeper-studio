import { describe, it, expect } from "vitest";
import {
  CancelError,
  CliError,
  type QueryResult,
  type StatementResult,
} from "@beekeeperstudio/rpc";
import { describeError } from "@/services/cliServer/mcp/errors";
import { limitQuery } from "@/services/cliServer/mcp/limitQuery";

describe("describeError", () => {
  it("shows the MCP hint over the one for bks", () => {
    const error = new CliError("NOT_FOUND", "test message", {
      hint: "base hint",
      mcpHint: "mcp hint",
    });
    expect(describeError(error)).toBe(
      "Error (NOT_FOUND): test message\nmcp hint",
    );
  });

  it("shows what the database said about a failed query", () => {
    const error = new CliError("QUERY_FAILED", 'column "nme" does not exist', {
      details: {
        code: "42703",
        hint: 'Perhaps you meant "name".',
        position: "8",
      },
    });
    expect(describeError(error)).toBe(
      [
        'Error (QUERY_FAILED): column "nme" does not exist',
        'Database hint: Perhaps you meant "name".',
        "Position: 8",
      ].join("\n"),
    );
  });

  it("says a cancelled call was cancelled", () => {
    expect(describeError(new CancelError("1"))).toBe(
      "Error (CANCELLED): The request was cancelled.",
    );
  });

  it("reports anything else as INTERNAL", () => {
    expect(describeError(new Error("boom"))).toBe("Error (INTERNAL): boom");
  });
});

describe("limitQuery", () => {
  function statement(rows: Record<string, unknown>[]): StatementResult {
    return {
      command: "SELECT",
      columns: Object.keys(rows[0] ?? {}),
      rows,
      rowCount: rows.length,
      totalRowCount: rows.length,
      truncated: false,
      maxRows: 20000,
      affectedRows: null,
    };
  }

  it("returns at most maxRows rows per statement", () => {
    const result: QueryResult = {
      results: [
        statement([{ id: 1 }, { id: 2 }, { id: 3 }]),
        statement([{ n: 1 }]),
      ],
    };
    const { results } = limitQuery(result, 2);
    expect(results[0]).toMatchObject({
      rows: [{ id: 1 }, { id: 2 }],
      rowCount: 2,
      truncated: true,
    });
    expect(results[1]).toMatchObject({ rows: [{ n: 1 }], truncated: false });
  });

  it("cuts long text and binary values", () => {
    const { results } = limitQuery(
      {
        results: [
          statement([
            {
              body: "x".repeat(1500),
              blob: {
                type: "binary",
                encoding: "hex",
                data: "ab".repeat(1000),
              },
            },
          ]),
        ],
      },
      100,
    );
    const [row] = results[0].rows as any[];
    expect(row.body).toBe("x".repeat(1000) + "… (1500 characters)");
    expect(row.blob.data).toBe("ab".repeat(500) + "… (2000 hex digits)");
  });
});
