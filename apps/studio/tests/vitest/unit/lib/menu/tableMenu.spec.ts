import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Mock } from "vitest";
import { buildCopyText, buildTiledPasteData, extractRanges, freezeColumnMenuItems } from "@/lib/menu/tableMenu";
import { PostgresData } from "@/shared/lib/dialects/postgresql";
import { MysqlData } from "@/shared/lib/dialects/mysql";
import { SqlServerData } from "@/shared/lib/dialects/sqlserver";
import { SqliteData } from "@/shared/lib/dialects/sqlite";
import Vue from "vue";

// Mock the ElectronPlugin clipboard
vi.mock("@/lib/NativeWrapper", () => ({
  ElectronPlugin: {
    clipboard: {
      writeText: vi.fn(),
    },
  },
}));

// Mock Vue.prototype.$util.send
const mockSend = vi.fn();
Object.defineProperty(Vue.prototype, "$util", {
  value: {
    send: mockSend,
  },
  writable: true,
  configurable: true,
});

describe("buildCopyText - asIn type", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Default mock for conn/listTableColumns - varchar column
    mockSend.mockImplementation((event: string) => {
      if (event === "conn/listTableColumns") {
        return Promise.resolve([{ columnName: "name", dataType: "varchar" }]);
      }
      return Promise.resolve(null);
    });
  });

  describe("string escaping with different dialects", () => {
    it.each([
      ['PostgreSQL', PostgresData.escapeString],
      ['MySQL', MysqlData.escapeString],
      ['SQL Server', SqlServerData.escapeString],
      ['SQLite', SqliteData.escapeString],
      ['defaultEscapeString (fallback)', undefined],
    ])('should escape strings using %s', async (_name, escapeString) => {
      const rangeData = [{ name: "test's value" }];

      const text = await buildCopyText(rangeData, {
        type: "asIn",
        table: "users",
        schema: "public",
        escapeString,
      });

      // All dialects use the same quote-doubling approach
      const escapedValue = "test''s value";
      expect(text).toEqual(`(\n'${escapedValue}'\n)`);
    });
  });

  describe("dataType handling", () => {
    it("should not quote numeric types", async () => {
      mockSend.mockResolvedValue([{ columnName: "id", dataType: "integer" }]);

      const rangeData = [{ id: 123 }];

      const text = await buildCopyText(rangeData, {
        type: "asIn",
        table: "users",
        schema: "public",
        escapeString: PostgresData.escapeString,
      });

      expect(text).toEqual(`(\n123\n)`);
    });

    it("should quote strings and handle undefined/missing dataType gracefully", async () => {
      // Case 1: Column exists but dataType is undefined
      mockSend.mockResolvedValue([{ columnName: "name", dataType: undefined }]);
      await testCopy([{ name: "test1" }], "'test1'");

      // Case 2: Column not found in metadata (simulates query results)
      mockSend.mockResolvedValue([{ columnName: "other", dataType: "varchar" }]);
      await testCopy([{ name: "test2" }], "'test2'");

      // Case 3: Normal string type
      mockSend.mockResolvedValue([{ columnName: "name", dataType: "varchar" }]);
      await testCopy([{ name: "test3" }], "'test3'");

      async function testCopy(data: any[], expectedValue: string) {
        const text = await buildCopyText(data, {
          type: "asIn",
          table: "users",
          schema: "public",
          escapeString: PostgresData.escapeString,
        });
        expect(text).toEqual(`(\n${expectedValue}\n)`);
      }
    });
  });

  describe("multiple values and edge cases", () => {
    it("should handle multiple values", async () => {
      const rangeData = [{ name: "Alice" }, { name: "Bob's" }, { name: "Charlie" }];

      const text = await buildCopyText(rangeData, {
        type: "asIn",
        table: "users",
        schema: "public",
        escapeString: PostgresData.escapeString,
      });

      const expected = `(
'Alice',
'Bob''s',
'Charlie'
)`;
      expect(text).toEqual(expected);
    });

    it("should handle various special characters in strings", async () => {
      const testCases = [
        { input: "O'Reilly", expected: "O''Reilly" },
        { input: "It''s", expected: "It''''s" },
        { input: "value'with'multiple'quotes", expected: "value''with''multiple''quotes" },
        { input: "no quotes here", expected: "no quotes here" },
      ];

      for (const { input, expected } of testCases) {
        const rangeData = [{ name: input }];

        const text = await buildCopyText(rangeData, {
          type: "asIn",
          table: "users",
          schema: "public",
          escapeString: PostgresData.escapeString,
        });

        expect(text).toEqual(`(
'${expected}'
)`);
      }
    });

    it("should handle null values", async () => {
      const rangeData = [{ name: null }];

      const text = await buildCopyText(rangeData, {
        type: "asIn",
        table: "users",
        schema: "public",
        escapeString: PostgresData.escapeString,
      });

      // null should be converted to string "null" and escaped
      expect(text).toContain("null");
    });
  });
});

describe("buildTiledPasteData", () => {
  it("tiles an exact multiple to fill the whole selection", () => {
    // Copy 2 rows into a 4-row selection -> both rows pasted twice.
    const { pasteData, rowCount, colCount } = buildTiledPasteData(
      [["a"], ["b"]],
      4,
      1
    );
    expect(rowCount).toBe(4);
    expect(colCount).toBe(1);
    expect(pasteData).toEqual([["a"], ["b"], ["a"], ["b"]]);
  });

  it("tiles columns across an exact multiple selection", () => {
    // Copy 1x2 into a 1x4 selection -> the two columns repeat.
    const { pasteData, rowCount, colCount } = buildTiledPasteData(
      [["a", "b"]],
      1,
      4
    );
    expect(rowCount).toBe(1);
    expect(colCount).toBe(4);
    expect(pasteData).toEqual([["a", "b", "a", "b"]]);
  });

  it("tiles both axes together", () => {
    const { pasteData, rowCount, colCount } = buildTiledPasteData(
      [["a", "b"], ["c", "d"]],
      4,
      4
    );
    expect(rowCount).toBe(4);
    expect(colCount).toBe(4);
    expect(pasteData).toEqual([
      ["a", "b", "a", "b"],
      ["c", "d", "c", "d"],
      ["a", "b", "a", "b"],
      ["c", "d", "c", "d"],
    ]);
  });

  it("floors to whole tiles when the selection is not an exact multiple", () => {
    // Copy 3 rows into a 7-row selection -> two whole tiles (6 rows); the
    // leftover 7th row is dropped and left untouched.
    const { pasteData, rowCount } = buildTiledPasteData(
      [["a"], ["b"], ["c"]],
      7,
      1
    );
    expect(rowCount).toBe(6);
    expect(pasteData).toEqual([
      ["a"], ["b"], ["c"], ["a"], ["b"], ["c"],
    ]);
  });

  it("expands to the block's own size when the selection is smaller", () => {
    // Copy 2 rows but only 1 cell selected -> still pastes the full block.
    const { pasteData, rowCount, colCount } = buildTiledPasteData(
      [["a"], ["b"]],
      1,
      1
    );
    expect(rowCount).toBe(2);
    expect(colCount).toBe(1);
    expect(pasteData).toEqual([["a"], ["b"]]);
  });

  it("pastes the block once when the selection matches its size", () => {
    const { pasteData } = buildTiledPasteData([["a", "b"], ["c", "d"]], 2, 2);
    expect(pasteData).toEqual([["a", "b"], ["c", "d"]]);
  });

  it("sizes columns from the widest row when rows are ragged", () => {
    // colCount is driven by the widest row (2). Missing cells in shorter rows
    // tile as `undefined` at the corresponding position.
    const { pasteData, colCount } = buildTiledPasteData(
      [["a", "b"], ["c"]],
      2,
      4
    );
    expect(colCount).toBe(4);
    expect(pasteData).toEqual([
      ["a", "b", "a", "b"],
      ["c", undefined, "c", undefined],
    ]);
  });
});

describe("copying a selection with duplicate column titles", () => {
  // SELECT 1 num, 2 num, 3 num: three columns, one title
  const column = (field: string, title: string) => ({
    getField: () => field,
    getDefinition: () => ({ title }),
  });
  const range = {
    getData: () => [{ c0: 1, c1: 2, c2: 3 }],
    getColumns: () => [column("c0", "num"), column("c1", "num"), column("c2", "num")],
  };

  it("keeps every column, keyed by unique names", () => {
    const { data, titles } = extractRanges([range as any]);
    expect(data).toEqual([{ num: 1, num_2: 2, num_3: 3 }]);
    expect(titles).toEqual({ num: "num", num_2: "num", num_3: "num" });
  });

  it("copies every column, with the real titles in header rows", async () => {
    const { data, titles } = extractRanges([range as any]);
    const copy = (type: any) => buildCopyText(data, { type }, titles);

    expect(await copy("plain")).toBe("1\t2\t3");
    expect(await copy("tsv")).toBe('"1"\t"2"\t"3"');
    // JSON needs distinct keys, like every other JSON copy and export
    expect(JSON.parse(await copy("json"))).toEqual([{ num: 1, num_2: 2, num_3: 3 }]);
    expect(await copy("columnName")).toBe("num num num");

    const markdown = (await copy("markdown")).split("\n");
    expect(markdown[0].match(/num/g)).toHaveLength(3);
    expect(markdown[0]).not.toMatch(/num_/);
    expect(markdown[2]).toMatch(/1 .*2 .*3/);
  });
});

describe("freezeColumnMenuItems", () => {
  const makeColumn = (field: string, frozen: boolean, allColumns: any[]) => ({
    getField: () => field,
    getDefinition: () => ({ frozen }),
    getTable: () => ({
      getColumns: () => allColumns,
    }),
  });

  it("returns no items for internal columns such as the row header", () => {
    const rowHeader = makeColumn("--row-header--bks", true, []);
    expect(freezeColumnMenuItems(rowHeader as any)).toEqual([]);
  });

  it("shows only Freeze column when no data columns are frozen", () => {
    const allCols: any[] = [];
    const colA = makeColumn("a", false, allCols);
    allCols.push(makeColumn("--row-header--bks", true, allCols), colA);

    const items = freezeColumnMenuItems(colA as any);
    expect(items).toHaveLength(1);
    expect(items[0].label).toContain("Freeze column");
  });

  it("shows Unfreeze column and Unfreeze all columns when the column is frozen", () => {
    const allCols: any[] = [];
    const colA = makeColumn("a", true, allCols);
    allCols.push(makeColumn("--row-header--bks", true, allCols), colA);

    const items = freezeColumnMenuItems(colA as any);
    expect(items).toHaveLength(2);
    expect(items[0].label).toContain("Unfreeze column");
    expect(items[1].label).toContain("Unfreeze all columns");
  });

  it("shows Freeze column and Unfreeze all columns when another data column is frozen", () => {
    const allCols: any[] = [];
    const colA = makeColumn("a", true, allCols);
    const colB = makeColumn("b", false, allCols);
    allCols.push(makeColumn("--row-header--bks", true, allCols), colA, colB);

    const items = freezeColumnMenuItems(colB as any);
    expect(items).toHaveLength(2);
    expect(items[0].label).toContain("Freeze column");
    expect(items[1].label).toContain("Unfreeze all columns");
  });
});
