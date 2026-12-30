import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { DBTestUtil } from "@tests/lib/db";
import { JsonExporter } from '@/lib/export/formats/json'
import tmp from 'tmp'
import fs from 'fs'

describe("CSV Exporter", () => {
  let dbfile;
  let util

  beforeAll(async () => {
    dbfile = tmp.fileSync()

    const config = {
      client: 'sqlite',
    }
    util = new DBTestUtil(config, dbfile.name, { dialect: 'sqlite' })
    util.extraTables = 1
    await util.setupdb()
    // addresses has one entry
    await util.knex.schema.createTable("toexport", (t) => {
      t.string("name")
    })
    await util.knex("toexport").insert([
      { name: 'foo' },
      { name: 'bar' },
      { name: 'ba\nz' }
    ]);

  })

  afterAll(async () => {
    await util.disconnect()
  })

  it("should create a simple json export", async () => {
    const filename = tmp.tmpNameSync()
    const exporter = new JsonExporter(
      filename,
      util.connection,
      { name: 'toexport' },
      '',
      '',
      [],
      { deleteOnAbort: true, chunkSize: 1 },
      { prettyprint: false }
    )
    await exporter.exportToFile()
    const result = fs.readFileSync(filename, { encoding: 'utf-8' })
    const parsed = JSON.parse(result)

    // it parses as valid JSON, and each row contains the correct column names
    expect(parsed.length).toBe(3)
    expect(Object.keys(parsed[0])).toStrictEqual(['name'])
  })

  it("keeps every column of a query whose columns share a name", async () => {
    const filename = tmp.tmpNameSync()
    const exporter = new JsonExporter(
      filename,
      util.connection,
      null,
      'SELECT 1 AS num, 2 AS num, 3 AS num UNION ALL SELECT 4, 5, 6',
      'dupes',
      [],
      { deleteOnAbort: true, chunkSize: 1 },
      { prettyprint: false }
    )
    await exporter.exportToFile()
    const parsed = JSON.parse(fs.readFileSync(filename, { encoding: 'utf-8' }))
    // JSON needs distinct keys, the same ones every JSON copy and download uses
    expect(parsed).toEqual([
      { num: 1, num_2: 2, num_3: 3 },
      { num: 4, num_2: 5, num_3: 6 },
    ])
  })

  it("keeps every digit of large integers", async () => {
    const filename = tmp.tmpNameSync()
    const exporter = new JsonExporter(
      filename,
      util.connection,
      null,
      'SELECT 1234567890123456789 AS id, 5 AS small',
      'bigids',
      [],
      { deleteOnAbort: true, chunkSize: 1 },
      { prettyprint: false }
    )
    await exporter.exportToFile()
    const result = fs.readFileSync(filename, { encoding: 'utf-8' })
    expect(JSON.parse(result)).toEqual([{ id: '1234567890123456789', small: 5 }])
  })

  it("exports bit(1) columns as 1 and 0", async () => {
    await util.knex.schema.raw("CREATE TABLE bitflags(id INTEGER PRIMARY KEY, flag bit(1))")
    await util.knex.schema.raw("INSERT INTO bitflags VALUES (1, 1), (2, 0)")

    const filename = tmp.tmpNameSync()
    const exporter = new JsonExporter(
      filename,
      util.connection,
      { name: 'bitflags' },
      '',
      '',
      [],
      { deleteOnAbort: true, chunkSize: 1 },
      { prettyprint: false }
    )
    await exporter.exportToFile()
    const result = fs.readFileSync(filename, { encoding: 'utf-8' })
    expect(JSON.parse(result)).toEqual([{ id: 1, flag: 1 }, { id: 2, flag: 0 }])
  })
})
