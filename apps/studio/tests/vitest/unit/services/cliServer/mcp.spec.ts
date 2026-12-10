import { describe, it, expect } from "vitest";
import {
  CancelError,
  CliError,
  type QueryResult,
  type StatementResult,
} from "@beekeeperstudio/rpc";
import {
  describeError,
  rewriteForMcp,
} from "@/services/cliServer/mcp/errors";
import { formatQuery } from "@/services/cliServer/mcp/format";
import { isMcpRequest } from "@/services/cliServer/mcp/McpHost";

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
      "Run `bks tables` or `bks views` to see the available names.",
      "Call `list_tables` or `list_views` to see the available names.",
    ],
    ["Pass --schema <schema> to pick one.", "Pass `schema` to pick one."],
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
    const error = new CliError("NOT_FOUND", "No saved query with id 3.", {
      hint: "Run `bks saved-queries list` to see the ids.",
    });
    expect(describeError(error)).toBe(
      "Error (NOT_FOUND): No saved query with id 3.\nCall `list_saved_queries` to see the ids.",
    );
  });

  it("shows what the database said about a failed query", () => {
    const error = new CliError("QUERY_FAILED", 'column "nme" does not exist', {
      details: { code: "42703", hint: 'Perhaps you meant "name".', position: "8" },
    });
    expect(describeError(error)).toBe(
      [
        'Error (QUERY_FAILED): column "nme" does not exist',
        'Database hint: Perhaps you meant "name".',
        "Position: 8",
      ].join("\n"),
    );
  });

  it("lists the open connections an error names", () => {
    const error = new CliError("AMBIGUOUS_CONNECTION", "2 connections are open.", {
      details: {
        connections: [
          { id: "a", name: "Dev", connectionType: "postgresql", readOnlyMode: false },
          { id: "b", name: "Prod", connectionType: "postgresql", readOnlyMode: true },
        ],
      },
    });
    expect(describeError(error)).toContain(
      "Open connections:\n  - Dev [postgresql] id=a\n  - Prod [postgresql] id=b (read only)",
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
      results: [
        statement([{ id: 1 }, { id: 2 }, { id: 3 }]),
        statement([{ n: 1 }]),
      ],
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

describe("isMcpRequest", () => {
  const request = (method: string) => ({ jsonrpc: "2.0" as const, id: 1, method });

  it("picks a request for anything bks has no method for", () => {
    expect(isMcpRequest(request("initialize"))).toBe(true);
    expect(isMcpRequest(request("server/discover"))).toBe(true);
    expect(isMcpRequest(request("tools/list"))).toBe(true);
  });

  it("leaves bks requests and notifications to the CLI server", () => {
    expect(isMcpRequest(request("listOpenConnections"))).toBe(false);
    expect(isMcpRequest(request("executeQuery"))).toBe(false);
    expect(
      isMcpRequest({ jsonrpc: "2.0", method: "$/cancelRequest", params: { id: 1 } }),
    ).toBe(false);
  });
});
