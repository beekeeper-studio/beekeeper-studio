import { EditorState } from "@codemirror/state"
import { Completion, CompletionContext, CompletionResult, CompletionSource } from "@codemirror/autocomplete"
import { PostgreSQL } from "@codemirror/lang-sql"
import { describe, expect, it } from "vitest"
import { extensions as sql, SQLExtensionsConfig } from "../../../lib/components/sql-text-editor/extensions"
import { scanStatementTables } from "../../../lib/components/sql-text-editor/extensions/joinCompletion"
import type { TableRelation } from "../../../lib/components/types"

const schema = {
  orders: ["id", "store_id", "customer_id"],
  customers: ["id", "name"],
  order_items: ["order_id", "store_id", "product_id"],
  products: ["id", "name"],
  audit_log: ["id"],
  users: ["id", "name"],
  tickets: ["id", "created_by", "updated_by"],
  employees: ["id", "manager_id"],
}

const relations: TableRelation[] = [
  { constraintName: "orders_customer_fk", fromTable: "orders", fromColumns: ["customer_id"], toTable: "customers", toColumns: ["id"] },
  { constraintName: "order_items_order_fk", fromTable: "order_items", fromColumns: ["order_id", "store_id"], toTable: "orders", toColumns: ["id", "store_id"] },
  { constraintName: "tickets_created_by_fk", fromTable: "tickets", fromColumns: ["created_by"], toTable: "users", toColumns: ["id"] },
  { constraintName: "tickets_updated_by_fk", fromTable: "tickets", fromColumns: ["updated_by"], toTable: "users", toColumns: ["id"] },
  { constraintName: "employees_manager_fk", fromTable: "employees", fromColumns: ["manager_id"], toTable: "employees", toColumns: ["id"] },
]

/** Fake getter: every relation touching the table, both directions. */
function relationsFor(list: TableRelation[]) {
  return (entity: { name: string }) =>
    list.filter((r) =>
      r.fromTable.toLowerCase() === entity.name.toLowerCase() ||
      r.toTable.toLowerCase() === entity.name.toLowerCase()
    )
}

async function complete(doc: string, conf: Partial<SQLExtensionsConfig> = {}): Promise<Completion[]> {
  const cur = doc.indexOf("|")
  doc = doc.slice(0, cur) + doc.slice(cur + 1)
  const state = EditorState.create({
    doc,
    selection: { anchor: cur },
    extensions: [
      sql({
        schema,
        dialect: PostgreSQL,
        disableKeywordCompletion: true,
        relationsGetter: relationsFor(relations),
        ...conf,
      } as SQLExtensionsConfig),
    ],
  })
  const source = state.languageDataAt<CompletionSource>("autocomplete", cur)[0]
  const result = (await source(new CompletionContext(state, cur, true))) as CompletionResult | null
  return result ? [...result.options] : []
}

const joins = (options: Completion[]) =>
  options.filter((o) => o.type === "join").map((o) => o.label)

describe("scanStatementTables", () => {
  it("returns tables in order with schemas and aliases", () => {
    expect(scanStatementTables('select * from a x join "B C" as y left join s.t on ')).toEqual([
      { name: "a", alias: "x" },
      { name: "B C", alias: "y" },
      { name: "t", schema: "s" },
    ])
  })
})

describe("ON condition completion", () => {
  it("simple FK with aliases", async () => {
    expect(joins(await complete("select * from orders o join customers c on |"))).toEqual([
      "c.id = o.customer_id",
    ])
  })

  it("uses the table name when there is no alias", async () => {
    expect(joins(await complete("select * from public.orders join customers on |"))).toEqual([
      "customers.id = public.orders.customer_id",
    ])
  })

  it("composite key", async () => {
    expect(joins(await complete("select * from orders o join order_items oi on |"))).toEqual([
      "oi.order_id = o.id AND oi.store_id = o.store_id",
    ])
  })

  it("multiple relationships", async () => {
    expect(joins(await complete("select * from users u join tickets t on |"))).toEqual([
      "t.created_by = u.id",
      "t.updated_by = u.id",
    ])
  })

  it("chain picks any left table", async () => {
    const result = joins(await complete(
      "select * from customers c join orders o on c.id = o.customer_id join order_items oi on |"
    ))
    expect(result).toEqual(["oi.order_id = o.id AND oi.store_id = o.store_id"])
  })

  it("self-referencing key", async () => {
    expect(joins(await complete("select * from employees e join employees m on |"))).toEqual([
      "m.manager_id = e.id",
      "m.id = e.manager_id",
    ])
  })

  it("quotes identifiers that need quoting", async () => {
    const quoted: TableRelation[] = [
      { fromTable: "Orders", fromColumns: ["customer_id"], toTable: "customers", toColumns: ["id"] },
    ]
    const result = joins(await complete('select * from "Orders" join customers c on |', {
      schema: { ...schema, Orders: ["customer_id"] },
      relationsGetter: relationsFor(quoted),
    }))
    expect(result).toEqual(['c.id = "Orders".customer_id'])
  })

  it("ignores tables from a previous statement", async () => {
    const result = joins(await complete("select * from users u;\nselect * from tickets t join users x on |"))
    expect(result).toEqual(["x.id = t.created_by", "x.id = t.updated_by"])
  })

  it("ranks conditions above columns", async () => {
    const options = await complete("select * from orders o join customers c on |", {
      columnsGetter: () => ["some_column"],
    })
    const conditions = options.filter((o) => o.type === "join")
    expect(conditions.length).toBeGreaterThan(0)
    expect(conditions.every((o) => (o.boost ?? 0) > 10)).toBe(true)
  })

  it("no getter leaves completion unchanged", async () => {
    const options = await complete("select * from orders o join customers c on |", {
      relationsGetter: undefined,
    })
    expect(joins(options)).toEqual([])
  })

  it("falls back when the getter throws", async () => {
    const options = await complete("select * from orders o join customers c on |", {
      relationsGetter: () => Promise.reject(new Error("boom")),
      columnsGetter: () => ["fallback_column"],
    })
    expect(joins(options)).toEqual([])
    expect(options.some((o) => o.label === "fallback_column")).toBe(true)
  })
})

describe("related table ranking after JOIN", () => {
  const option = (options: Completion[], label: string) =>
    options.find((o) => o.label === label && o.type !== "join")

  it("ranks related tables first after JOIN", async () => {
    const options = await complete("select * from orders o join |")
    const customers = option(options, "customers")
    const orderItems = option(options, "order_items")
    const products = option(options, "products")
    const auditLog = option(options, "audit_log")
    expect(customers?.detail).toBe("related")
    expect(orderItems?.detail).toBe("related")
    expect(products?.detail).not.toBe("related")
    expect(customers!.boost ?? 0).toBeGreaterThan(products!.boost ?? 0)
    expect(orderItems!.boost ?? 0).toBeGreaterThan(auditLog!.boost ?? 0)
  })

  it("considers every table already in the statement", async () => {
    const options = await complete("select * from customers c join orders o on c.id = o.customer_id join |")
    expect(option(options, "order_items")?.detail).toBe("related")
  })

  it("partial prefix still ranks", async () => {
    const options = await complete("select * from orders join cu|")
    expect(option(options, "customers")?.detail).toBe("related")
  })

  it("no getter leaves table boosts unchanged", async () => {
    const options = await complete("select * from orders o join |", { relationsGetter: undefined })
    expect(options.some((o) => o.detail === "related")).toBe(false)
  })

  it("falls back when the getter throws", async () => {
    const options = await complete("select * from orders o join |", {
      relationsGetter: () => { throw new Error("boom") },
    })
    expect(option(options, "customers")).toBeDefined()
    expect(options.some((o) => o.detail === "related")).toBe(false)
  })
})
