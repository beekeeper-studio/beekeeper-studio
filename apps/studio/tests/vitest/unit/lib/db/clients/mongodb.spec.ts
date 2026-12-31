import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { MongoClient, ObjectId } from "mongodb"
import { MongoDBClient, urlUsesGssapi } from "@commercial/backend/lib/db/clients/mongodb"
import { createServer } from "@commercial/backend/lib/db/server"
import { CsvExporter } from "@/lib/export/formats/csv"
import { JsonExporter } from "@/lib/export/formats/json"
import { Mutators } from "@/lib/data/tools"

describe("urlUsesGssapi", () => {
  it("detects GSSAPI on a standard URL", () => {
    expect(urlUsesGssapi("mongodb://user%40REALM@host.example.com/?authMechanism=GSSAPI")).toBe(true)
  })

  it("is case-insensitive on the mechanism value", () => {
    expect(urlUsesGssapi("mongodb://host/?authMechanism=gssapi")).toBe(true)
  })

  it("detects GSSAPI alongside other query params", () => {
    expect(urlUsesGssapi("mongodb://host/?authMechanism=GSSAPI&authMechanismProperties=SERVICE_NAME:mongodb")).toBe(true)
  })

  it("detects GSSAPI on a multi-host seed list the URL parser can't handle", () => {
    expect(urlUsesGssapi("mongodb://h1.example.com,h2.example.com:27017/?authMechanism=GSSAPI")).toBe(true)
  })

  it("returns false for other auth mechanisms", () => {
    expect(urlUsesGssapi("mongodb://user:pass@host/?authMechanism=SCRAM-SHA-256")).toBe(false)
  })

  it("returns false when no auth mechanism is given", () => {
    expect(urlUsesGssapi("mongodb://user:pass@host/db")).toBe(false)
  })

  it("returns false for empty/undefined input", () => {
    expect(urlUsesGssapi("")).toBe(false)
    expect(urlUsesGssapi(undefined as unknown as string)).toBe(false)
  })
})

describe("MongoDBClient initial database", () => {
  // Only the network call is stubbed, so the driver still reads the database from the URL
  beforeEach(() => {
    vi.spyOn(MongoClient.prototype, "connect").mockImplementation(async function () { return this })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  function serverFor(url: string) {
    return createServer({ client: "mongodb", url } as any)
  }

  async function databasesInUse(client: MongoDBClient) {
    return {
      shell: (await client.runtime.evaluate("db.getName()")).printable,
      client: client.db,
    }
  }

  it("uses the database from the URL when none is given", async () => {
    const client = serverFor("mongodb://localhost:27017/sakila?authSource=admin").createConnection(undefined) as MongoDBClient
    await client.connect()

    expect(await databasesInUse(client)).toEqual({ shell: "sakila", client: "sakila" })
  })

  it("prefers the given database over the one in the URL", async () => {
    const client = serverFor("mongodb://localhost:27017/sakila").createConnection("other") as MongoDBClient
    await client.connect()

    expect(await databasesInUse(client)).toEqual({ shell: "other", client: "other" })
  })

  it("uses the driver's default database when there is none anywhere", async () => {
    const client = serverFor("mongodb://localhost:27017").createConnection(undefined) as MongoDBClient
    await client.connect()

    expect(await databasesInUse(client)).toEqual({ shell: "test", client: "test" })
  })

  it("uses the selected database after switching from the one in the URL", async () => {
    const server = serverFor("mongodb://localhost:27017/sakila")
    const first = server.createConnection(undefined) as MongoDBClient
    await first.connect()
    const second = server.createConnection("other") as MongoDBClient
    await second.connect()

    expect(await databasesInUse(second)).toEqual({ shell: "other", client: "other" })
    expect(await databasesInUse(first)).toEqual({ shell: "sakila", client: "sakila" })
  })
})

describe("MongoDBClient.listTables", () => {
  it("returns collections sorted by name", async () => {
    const client = new MongoDBClient(null, { database: "test" } as any)
    const collections = [{ name: "users" }, { name: "Accounts" }, { name: "orders" }, { name: "audit_log" }]
    client.conn = {
      db: () => ({ listCollections: () => ({ toArray: async () => collections }) }),
    } as any

    const tables = await client.listTables()

    expect(tables.map((t) => t.name)).toEqual(["Accounts", "audit_log", "orders", "users"])
  })
})

describe("MongoDBClient.executeQuery read-only", () => {
  function createClient() {
    const client = new MongoDBClient(null, { database: "test" } as any)
    const execute = vi.fn().mockResolvedValue([])
    client.queryLeaf = { execute } as any
    return { client, execute }
  }

  it("blocks writes when forceReadOnly is set", async () => {
    const { client, execute } = createClient()

    await expect(
      client.executeQuery("DELETE FROM users WHERE id = 1", { forceReadOnly: true })
    ).rejects.toThrow(/Read-Only Mode/)
    expect(execute).not.toHaveBeenCalled()
  })

  it("runs nothing when a script mixes reads and writes", async () => {
    const { client, execute } = createClient()

    await expect(
      client.executeQuery("SELECT * FROM users; DELETE FROM users WHERE id = 1", { forceReadOnly: true })
    ).rejects.toThrow(/Read-Only Mode/)
    expect(execute).not.toHaveBeenCalled()
  })

  it("allows reads when forceReadOnly is set", async () => {
    const { client, execute } = createClient()

    await client.executeQuery("SELECT * FROM users", { forceReadOnly: true })

    expect(execute).toHaveBeenCalledWith("SELECT * FROM users")
  })

  it("allows writes when no options are passed", async () => {
    const { client, execute } = createClient()

    await client.executeQuery("DELETE FROM users WHERE id = 1")

    expect(execute).toHaveBeenCalledTimes(1)
  })
})

function fakeCursor(docs: any[]) {
  let index = 0
  return {
    on: vi.fn(),
    close: vi.fn(),
    hasNext: async () => index < docs.length,
    next: async () => docs[index++],
    readBufferedDocuments: () => {
      const rest = docs.slice(index)
      index = docs.length
      return rest
    },
  }
}

describe("MongoDBClient streaming", () => {
  it("returns row values in the same order as the columns", async () => {
    const client = new MongoDBClient(null, { database: "test" } as any)
    const docs = [
      { _id: "1", zebra: "Z1", apple: "A1", mango: "M1" },
      { _id: "2", mango: "M2", zebra: "Z2" },
    ]
    vi.spyOn(client as any, "buildSelectTopCursor").mockReturnValue(fakeCursor(docs))
    vi.spyOn(client, "listTableColumns").mockResolvedValue(
      ["_id", "apple", "mango", "zebra"].map((columnName) => ({ tableName: "qa_order", columnName, dataType: "string" })) as any
    )

    const { columns, cursor } = await client.selectTopStream("qa_order", [], [], 100)
    await cursor.start()
    const rows = await cursor.read()

    expect(columns.map((c) => c.columnName)).toEqual(["_id", "apple", "mango", "zebra"])
    expect(rows).toEqual([
      ["1", "A1", "M1", "Z1"],
      ["2", undefined, "M2", "Z2"],
    ])
  })

  it("falls back to the document fields when the table columns come back empty", async () => {
    const client = new MongoDBClient(null, { database: "test" } as any)
    const docs = [
      { _id: "1", name: "a" },
      { _id: "2", name: "b" },
    ]
    vi.spyOn(client as any, "buildSelectTopCursor").mockReturnValue(fakeCursor(docs))
    vi.spyOn(client, "listTableColumns").mockResolvedValue([])

    const { cursor } = await client.selectTopStream("qa_empty_sample", [], [], 100)
    await cursor.start()
    const rows = await cursor.read()

    expect(cursor.columns.map((c) => c.columnName)).toEqual(["_id", "name"])
    expect(rows).toEqual([
      ["1", "a"],
      ["2", "b"],
    ])
  })

  it("lines up query results with the columns when documents differ in field order", async () => {
    const client = new MongoDBClient(null, { database: "test" } as any)
    const docs = [
      { title: "ACADEMY DINOSAUR", year: 2006 },
      { year: 2007, title: "ACE GOLDFINGER", rating: "G" },
    ]
    client.queryLeaf = { executeCursor: async () => fakeCursor(docs) } as any

    const { cursor } = await client.queryStream("SELECT * FROM films", 100)
    await cursor.start()
    const rows = await cursor.read()

    expect(cursor.columns.map((c) => c.columnName)).toEqual(["title", "year", "rating"])
    expect(rows).toEqual([
      ["ACADEMY DINOSAUR", 2006, undefined],
      ["ACE GOLDFINGER", 2007, "G"],
    ])
  })
})

describe("MongoDBClient ObjectIds", () => {
  const ID = "64a1b1c2e4b0a1b2c3d4e5f1"
  const FILM_ID = "64a1b1c2e4b0a1b2c3d4e5f2"
  const RELEASED = new Date("2006-01-01T00:00:00.000Z")

  function filmDoc() {
    return {
      _id: new ObjectId(ID),
      title: "ACADEMY DINOSAUR",
      actors: { films: [{ film_id: new ObjectId(FILM_ID) }] },
      tags: [new ObjectId(FILM_ID)],
      released: RELEASED,
    }
  }

  const expectedRow = [ID, "ACADEMY DINOSAUR", { films: [{ film_id: FILM_ID }] }, [FILM_ID], RELEASED]

  it("returns top-level and nested ObjectIds in query results as hex strings", async () => {
    const client = new MongoDBClient(null, { database: "test" } as any)
    client.queryLeaf = { execute: vi.fn().mockResolvedValue([filmDoc()]) } as any

    const [result] = await client.executeQuery("SELECT * FROM films")

    expect(result.rows).toEqual([{
      _id: ID,
      title: "ACADEMY DINOSAUR",
      actors: { films: [{ film_id: FILM_ID }] },
      tags: [FILM_ID],
      released: RELEASED,
    }])
  })

  it("streams ObjectIds as hex strings when exporting a query", async () => {
    const client = new MongoDBClient(null, { database: "test" } as any)
    client.queryLeaf = { executeCursor: async () => fakeCursor([filmDoc()]) } as any

    const { cursor } = await client.queryStream("SELECT * FROM films", 100)
    await cursor.start()

    expect(await cursor.read()).toEqual([expectedRow])
  })

  it("streams ObjectIds as hex strings when exporting a table", async () => {
    const client = new MongoDBClient(null, { database: "test" } as any)
    vi.spyOn(client as any, "buildSelectTopCursor").mockReturnValue(fakeCursor([filmDoc()]))
    vi.spyOn(client, "listTableColumns").mockResolvedValue(
      ["_id", "title", "actors", "tags", "released"].map((columnName) => ({ tableName: "films", columnName, dataType: "unknown" })) as any
    )

    const { cursor } = await client.selectTopStream("films", [], [], 100)
    await cursor.start()

    expect(await cursor.read()).toEqual([expectedRow])
  })

  it("writes ObjectIds as hex in CSV and JSON exports", async () => {
    const client = new MongoDBClient(null, { database: "test" } as any)
    client.queryLeaf = { executeCursor: async () => fakeCursor([filmDoc()]) } as any
    const { cursor } = await client.queryStream("SELECT * FROM films", 100)
    await cursor.start()
    const [row] = await cursor.read()
    const options = { chunkSize: 100, deleteOnAbort: false }
    const csv = new CsvExporter("films.csv", client, null, "SELECT * FROM films", "films", [], options, { header: true, delimiter: "," }, false)
    const json = new JsonExporter("films.json", client, null, "SELECT * FROM films", "films", [], options, { prettyprint: false }, false)

    // same steps Export.exportData runs on every row
    const csvLine = csv.formatRow(Mutators.mutateRow(row, [], csv.preserveComplex))
    const jsonRow = JSON.parse(json.formatRow(Mutators.mutateRow(row, [], json.preserveComplex)))

    expect(csvLine).toBe(
      `${ID},ACADEMY DINOSAUR,"{""films"":[{""film_id"":""${FILM_ID}""}]}","[""${FILM_ID}""]",2006-01-01T00:00:00.000Z`
    )
    expect(jsonRow).toEqual({
      col_1: ID,
      col_2: "ACADEMY DINOSAUR",
      col_3: { films: [{ film_id: FILM_ID }] },
      col_4: [FILM_ID],
      col_5: "2006-01-01T00:00:00.000Z",
    })
  })
})
