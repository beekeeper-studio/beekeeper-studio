import { describe, it, expect } from "vitest"
import { splitBatches } from "@commercial/backend/lib/db/clients/sybase/batches"
import { sybaseLiteral } from "@commercial/backend/lib/db/clients/sybase"

describe("Sybase ASE batches", () => {
  it("turns statement semicolons into newlines", () => {
    expect(splitBatches("select 1; select 2;")).toEqual(["select 1\n select 2\n"])
  })

  it("splits on go lines", () => {
    expect(splitBatches("create table t (a int)\ngo\nselect * from t\n  GO  \n")).toEqual([
      "create table t (a int)",
      "select * from t",
    ])
  })

  it("leaves semicolons in strings, names and comments alone", () => {
    const sql = "select 'a;b', \"c;d\", [e;f] -- g;h\n/* i;\n go\n j; */ select 1;"
    expect(splitBatches(sql)).toEqual(["select 'a;b', \"c;d\", [e;f] -- g;h\n/* i;\n go\n j; */ select 1\n"])
  })

  it("handles doubled quotes", () => {
    expect(splitBatches("select 'it''s; fine'; select ']]'")).toEqual(["select 'it''s; fine'\n select ']]'"])
  })

  it("drops empty batches", () => {
    expect(splitBatches("go\n\ngo\n")).toEqual([])
  })
})

describe("Sybase ASE literals", () => {
  it("leaves numbers bare for numeric columns", () => {
    expect(sybaseLiteral("42", "int")).toBe("42")
    expect(sybaseLiteral("-1.50", "numeric(10,2)")).toBe("-1.50")
    expect(sybaseLiteral(7)).toBe("7")
  })

  it("quotes text, even numeric text for text columns", () => {
    expect(sybaseLiteral("42", "varchar(10)")).toBe("'42'")
    expect(sybaseLiteral("O'Brien", "varchar(10)")).toBe("'O''Brien'")
    expect(sybaseLiteral("", "varchar(10)")).toBe("''")
    expect(sybaseLiteral("abc", "int")).toBe("'abc'")
  })

  it("writes booleans, nulls and binary", () => {
    expect(sybaseLiteral(true, "bit")).toBe("1")
    expect(sybaseLiteral("false", "bit")).toBe("0")
    expect(sybaseLiteral(null)).toBe("NULL")
    expect(sybaseLiteral(Buffer.from([1, 255]))).toBe("0x01ff")
    expect(sybaseLiteral("0xABCD", "varbinary(4)")).toBe("0xABCD")
  })
})
