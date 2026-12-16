// @vitest-environment node
import { describe, it, expect } from "vitest";
import {
  type QueryResult,
  type StatementResult,
} from "@beekeeperstudio/client";
import { limitQuery } from "@/services/cliServer/mcpHelpers";

describe("limitQuery", () => {
  function statement(columns: string[], rows: unknown[][]): StatementResult {
    return {
      command: "SELECT",
      columns,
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
        statement(["id"], [[1], [2], [3]]),
        statement(["n"], [[1]]),
      ],
    };
    const { results } = limitQuery(result, 2);
    expect(results[0]).toMatchObject({
      rows: [[1], [2]],
      rowCount: 2,
      truncated: true,
      maxRows: 2,
    });
    expect(results[1]).toMatchObject({ rows: [[1]], truncated: false });
  });

  it("cuts long text and binary values", () => {
    const { results } = limitQuery(
      {
        results: [
          statement(
            ["body", "blob"],
            [
              [
                "x".repeat(1500),
                { type: "binary", encoding: "hex", data: "ab".repeat(1000) },
              ],
            ],
          ),
        ],
      },
      100,
    );
    const [[body, blob]] = results[0].rows as any[];
    expect(body).toBe("x".repeat(1000) + "… (1500 characters)");
    expect(blob.data).toBe("ab".repeat(500) + "… (2000 hex digits)");
  });
});
