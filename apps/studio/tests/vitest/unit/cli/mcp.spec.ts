import { describe, it, expect } from "vitest";
import { CliError, QueryResult, StatementResult } from "@beekeeperstudio/rpc";
import { describeError, rewriteForMcp } from "@/cli/mcp/errors";
import { formatQuery } from "@/cli/mcp/format";

describe("rewriteForMcp", () => {
  it.each([
    [
      "Run `bks request-access` again to ask again.",
      "Call `request_access` again to ask again.",
    ],
    [
      "To change it, revoke this client in Beekeeper Studio (CLI icon at the bottom left), then run `bks request-access` again.",
      "To change it, revoke this client in Beekeeper Studio (CLI icon at the bottom left), then call `request_access` again.",
    ],
    [
      "Run `bks saved-queries list` to see the ids.",
      "Call `list_saved_queries` to see the ids.",
    ],
    [
      "Run `bks entities` to see the available names.",
      "Call `list_entities` to see the available names.",
    ],
    ["Pass --schema <schema> to pick one.", "Pass `schema` to pick one."],
    [
      "This connection has no schemas, so --schema was ignored.",
      "This connection has no schemas, so `schema` was ignored.",
    ],
    [
      "Pass --connection with the id of one of the open connections below.",
      "Pass `connection` with the id of one of the open connections below.",
    ],
    [
      "Connect again in Beekeeper Studio, then run the command again.",
      "Connect again in Beekeeper Studio, then call the tool again.",
    ],
    [
      "Run the command again once Beekeeper Studio is open and connected.",
      "Call the tool again once Beekeeper Studio is open and connected.",
    ],
  ])("rewrites %j", (hint, expected) => {
    expect(rewriteForMcp(hint)).toBe(expected);
  });

  it("leaves commands with no tool alone", () => {
    const hint = "Run `bks revoke <token>` first.";
    expect(rewriteForMcp(hint)).toBe(hint);
  });
});

describe("describeError", () => {
  it("rewrites the app's hint for MCP", () => {
    const error = new CliError("NOT_FOUND", 'No saved query has id 3.', {
      hint: "Run `bks saved-queries list` to see the ids.",
    });
    expect(describeError(error, "/tmp/cli.sock")).toBe(
      "Error (NOT_FOUND): No saved query has id 3.\nCall `list_saved_queries` to see the ids.",
    );
  });

  it("names the socket when the app is not running", () => {
    const error = Object.assign(new Error("connect ENOENT"), { code: "ENOENT" });
    const text = describeError(error, "/tmp/cli.sock");
    expect(text).toContain("Error (NOT_RUNNING)");
    expect(text).toContain("/tmp/cli.sock");
  });
});

describe("formatQuery", () => {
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
      results: [statement([{ id: 1 }, { id: 2 }, { id: 3 }]), statement([{ n: 1 }])],
    };
    const text = formatQuery(result, 2);
    expect(text).toContain("## Result 1 (SELECT, first 2 of 3 rows)");
    expect(text).toContain("## Result 2 (SELECT, 1 row)");
    expect(text).not.toMatch(/\| 3 +\|/);
    expect(text).toContain("Only part of the rows are shown.");
  });

  it("says nothing about limits when everything fits", () => {
    const text = formatQuery({ results: [statement([{ id: 1 }])] }, 100);
    expect(text).not.toContain("Only part of the rows");
    expect(text).not.toContain("are cut");
  });

  it("cuts long text and binary values", () => {
    const text = formatQuery(
      {
        results: [
          statement([
            {
              body: "x".repeat(1500),
              blob: { type: "binary", encoding: "hex", data: "ab".repeat(1000) },
            },
          ]),
        ],
      },
      100,
    );
    expect(text).toContain("… (1500 characters)");
    expect(text).toContain("… (2000 hex digits)");
    expect(text).not.toContain("x".repeat(1001));
    expect(text).toContain("Values longer than 1000 characters are cut.");
  });
});
