import { describe, it, expect } from "vitest";
import { searchItems, searchPrepared, prepareIndex, columnIndexItems, IndexItem } from "@/store/modules/SearchModule";

const column = (tableName: string, columnName: string, schemaName = 'public') =>
  ({ schemaName, tableName, columnName, dataType: 'text' })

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

describe("column search", () => {
  it("columnIndexItems titles columns by column name and drops duplicates", () => {
    const items = columnIndexItems([column('users', 'email'), column('users', 'email'), column('orders', 'email')])

    expect(items.map((i) => i.title)).toEqual(['email', 'email'])
    expect(items.every((i) => i.type === 'column')).toBe(true)
    expect(new Set(items.map((i) => i.id)).size).toBe(2)
  })

  it("searchPrepared matches columns by column name only", () => {
    const index = prepareIndex(columnIndexItems([column('user_emails', 'id'), column('users', 'email')]))

    const results = searchPrepared(index, 'email')

    expect(results.map((r) => (r.item as any).tableName)).toEqual(['users'])
  })

  it("searchPrepared caps results at the limit", () => {
    const rows = Array.from({ length: 100 }, (_, n) => column(`t${n}`, `id_${n}`))

    expect(searchPrepared(prepareIndex(columnIndexItems(rows)), 'id', 20)).toHaveLength(20)
  })

  it("matches and highlights non-ASCII column names", () => {
    const index = prepareIndex(columnIndexItems([column('produtos', 'preço'), column('people', '名前')]))

    expect(searchPrepared(index, 'preco')).toHaveLength(0)
    expect(searchPrepared(index, 'preço').map((r) => r.highlight)).toEqual(['<strong>preço</strong>'])
    expect(searchPrepared(index, '名前').map((r) => r.title)).toEqual(['名前'])
  })
});
