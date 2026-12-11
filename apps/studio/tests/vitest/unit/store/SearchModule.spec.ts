import { describe, it, expect } from "vitest";
import { searchItems, IndexItem } from "@/store/modules/SearchModule";

describe("searchItems", () => {
  it("highlights fuzzy matches at their original positions #4294", () => {
    const items: IndexItem[] = [
      { title: "app.user_accounts", item: "a", type: "table", id: "a" },
      { title: "app.orders", item: "b", type: "table", id: "b" },
    ];

    const results = searchItems(items, "uacc");

    expect(results.map((r) => r.id)).toEqual(["a"]);
    expect(results[0].highlight).toBe("app.<strong>u</strong>ser_<strong>acc</strong>ounts");
  });
});

describe("searchItems with connection type names", () => {
  const names = [
    "MySQL", "TiDB", "MariaDB", "Postgres", "SQLite", "LibSQL",
    "SQL Server", "Amazon Redshift", "SqlAnywhere",
  ];
  const items = names.map((title) => ({ title }));

  it("ranks names that start with the term above ones that contain it", () => {
    const results = searchItems(items, "sql").map((r) => r.title);
    const mysql = results.indexOf("MySQL");
    for (const prefixed of ["SQLite", "SQL Server", "SqlAnywhere"]) {
      expect(results.indexOf(prefixed)).toBeGreaterThanOrEqual(0);
      expect(results.indexOf(prefixed)).toBeLessThan(mysql);
    }
  });

  it("returns a single match for an exact name", () => {
    expect(searchItems(items, "mysql").map((r) => r.title)).toEqual(["MySQL"]);
  });
});
