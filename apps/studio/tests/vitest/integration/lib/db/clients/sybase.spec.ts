import { describe, it, expect, beforeAll, afterAll, vi } from "vitest"
import { IDbConnectionServerConfig } from "@/lib/db/types"
import { SybaseClient } from "@commercial/backend/lib/db/clients/sybase"

// Runs against a live ASE server, such as the docker ones of the
// sybase-ase-node repository (tools/dev-setup.sh):
//   SYBASE_HOST=localhost SYBASE_PORT=5000 (ASE 16.0) or 5015 (ASE 15.7)
//   SYBASE_USER=ase_test SYBASE_PASSWORD=ase_test_pw1 SYBASE_DATABASE=ase_node_test
const host = process.env.SYBASE_HOST

const T = 'bks_people'
const R = 'bks_pets'

describe.skipIf(!host)("Sybase ASE", () => {
  vi.setConfig({ testTimeout: 60000, hookTimeout: 120000 })

  let client: SybaseClient
  // the owner of the tables made here: dbo when the login owns the database
  let schema: string

  beforeAll(async () => {
    const config = {
      client: 'sybase',
      host,
      port: Number(process.env.SYBASE_PORT || 5000),
      user: process.env.SYBASE_USER || 'ase_test',
      password: process.env.SYBASE_PASSWORD || 'ase_test_pw1',
      osUser: null,
      ssh: null,
      sslCaFile: null,
      sslCertFile: null,
      sslKeyFile: null,
      sslRejectUnauthorized: false,
      ssl: false,
      domain: null,
      socketPath: null,
      socketPathEnabled: false,
      readOnlyMode: false,
    } as unknown as IDbConnectionServerConfig
    // Built directly, not with createServer(), so the other clients' native
    // drivers don't have to load
    const database = process.env.SYBASE_DATABASE || 'ase_node_test'
    client = new SybaseClient({ db: {}, config }, { database, connected: false, connecting: false })
    await client.connect()
    schema = await client.defaultSchema()

    for (const t of [R, T]) {
      await client.executeQuery(`if object_id('${t}') is not null drop table ${t}`)
    }
    await client.executeQuery(`
      create table ${T} (
        id int not null primary key,
        name varchar(40) null,
        age int null,
        balance numeric(10,2) default 0 not null,
        active bit default 1 not null,
        photo varbinary(16) null,
        born datetime null
      )
    `)
    await client.executeQuery(`
      create table ${R} (
        id int identity primary key,
        owner_id int not null references ${T}(id),
        kind varchar(20) not null
      )
    `)
    for (let i = 1; i <= 25; i++) {
      await client.executeQuery(`insert into ${T} (id, name, age, balance) values (${i}, 'person ${i}', ${20 + i}, ${i}.50)`)
    }
    await client.executeQuery(`insert into ${R} (owner_id, kind) values (1, 'cat')`)
  })

  afterAll(async () => {
    if (client) {
      await client.executeQuery(`drop table ${R}`)
      await client.executeQuery(`drop table ${T}`)
      await client.disconnect()
    }
  })

  it("reports the server version", async () => {
    expect(await client.versionString()).toMatch(/^ASE 1[56]\./)
  })

  it("lists databases, schemas and tables", async () => {
    expect(await client.listDatabases()).toContain('master')
    expect(await client.listSchemas()).toContain(schema)
    const tables = await client.listTables({ schema })
    expect(tables.map((t) => t.name)).toEqual(expect.arrayContaining([T, R]))
    expect(tables.find((t) => t.name === T)).toMatchObject({ schema, entityType: 'table' })
  })

  it("lists columns with their types", async () => {
    const columns = await client.listTableColumns(T, schema)
    expect(columns.map((c) => c.columnName)).toEqual(['id', 'name', 'age', 'balance', 'active', 'photo', 'born'])
    expect(columns.find((c) => c.columnName === 'name')).toMatchObject({ dataType: 'varchar(40)', nullable: true })
    expect(columns.find((c) => c.columnName === 'balance')).toMatchObject({ dataType: 'numeric(10,2)', nullable: false, hasDefault: true, defaultValue: '0' })
    expect(columns.find((c) => c.columnName === 'photo').bksField.bksType).toBe('BINARY')
  })

  it("finds primary keys, indexes and foreign keys", async () => {
    expect(await client.getPrimaryKeys(T, schema)).toEqual([{ columnName: 'id', position: 1 }])
    expect(await client.getPrimaryKey(T, schema)).toBe('id')
    const indexes = await client.listTableIndexes(T, schema)
    expect(indexes.find((i) => i.primary)).toMatchObject({ unique: true, columns: [{ name: 'id', order: 'ASC' }] })

    const outgoing = await client.getOutgoingKeys(R, schema)
    expect(outgoing).toHaveLength(1)
    expect(outgoing[0]).toMatchObject({ fromTable: R, fromColumn: 'owner_id', toTable: T, toColumn: 'id', toSchema: schema })
    const incoming = await client.getIncomingKeys(T, schema)
    expect(incoming[0]).toMatchObject({ fromTable: R, toTable: T })
    const props = await client.getTableProperties(R, schema)
    expect(props.indexes.length).toBeGreaterThan(0)
    expect(props.relations).toHaveLength(1)
    expect(props.size).toBeGreaterThan(0)
  })

  it("pages through table data", async () => {
    const orderBy = [{ field: 'id', dir: 'ASC' as const }]
    const first = await client.selectTop(T, 0, 10, orderBy, [], schema)
    expect(first.result.map((r) => r.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    expect(first.fields.map((f) => f.name)).toContain('balance')
    const third = await client.selectTop(T, 20, 10, orderBy, [], schema)
    expect(third.result.map((r) => r.id)).toEqual([21, 22, 23, 24, 25])
    expect(third.result[0].balance).toBe('21.50')
    expect(await client.getTableLength(T, schema)).toBe(25)
  })

  it("filters and sorts table data", async () => {
    const result = await client.selectTop(T, 0, 100, [{ field: 'age', dir: 'DESC' }], [{ field: 'age', type: '>=', value: '43' }], schema)
    expect(result.result.map((r) => r.id)).toEqual([25, 24, 23])
    const like = await client.selectTop(T, 0, 100, [], [{ field: 'name', type: 'like', value: 'person 1%' }], schema)
    expect(like.result).toHaveLength(11)
    const raw = await client.selectTop(T, 0, 100, [], "id in (2, 3)", schema)
    expect(raw.result).toHaveLength(2)
  })

  it("inserts, updates and deletes rows", async () => {
    await client.applyChanges({
      inserts: [{ table: T, schema, data: [{ id: 100, name: "O'Brien", age: '50', balance: '12.34', active: false, photo: new Uint8Array([1, 2, 255]) }] }],
    })
    let row = (await client.selectTop(T, 0, 10, [], "id = 100", schema)).result[0]
    expect(row).toMatchObject({ name: "O'Brien", age: 50, balance: '12.34', active: false })
    expect(Buffer.from(row.photo)).toEqual(Buffer.from([1, 2, 255]))

    const updated = await client.applyChanges({
      updates: [{ table: T, schema, column: 'age', value: '51', primaryKeys: [{ column: 'id', value: 100 }] }],
    })
    expect(updated[0]).toMatchObject({ id: 100, age: 51 })

    await client.applyChanges({ deletes: [{ table: T, schema, primaryKeys: [{ column: 'id', value: 100 }] }] })
    row = (await client.selectTop(T, 0, 10, [], "id = 100", schema)).result[0]
    expect(row).toBeUndefined()
  })

  it("rolls back every change when one fails", async () => {
    await expect(client.applyChanges({
      inserts: [{ table: T, schema, data: [{ id: 200, name: 'ok' }, { id: 1, name: 'duplicate key' }] }],
    })).rejects.toThrow()
    expect((await client.selectTop(T, 0, 10, [], "id = 200", schema)).result).toHaveLength(0)
  })

  it("runs queries with semicolons, go and several result sets", async () => {
    const results = await client.executeQuery(`
      select id, name from ${T} where id <= 2 order by id;
      select count(*) from ${T}
      go
      update ${T} set age = age where id = 1
    `)
    expect(results).toHaveLength(3)
    expect(results[0].fields.map((f) => f.name)).toEqual(['id', 'name'])
    expect(results[0].rows).toEqual([{ c0: 1, c1: 'person 1' }, { c0: 2, c1: 'person 2' }])
    expect(results[1].rows).toEqual([{ c0: 25 }])
    expect(results[2].affectedRows).toBe(1)
  })

  it("keeps a ; inside a string", async () => {
    const results = await client.executeQuery(`select 'a;b' as v`)
    expect(results[0].rows).toEqual([{ c0: 'a;b' }])
  })

  it("returns COMPUTE totals as their own result set", async () => {
    const results = await client.executeQuery(`select age from ${T} where id <= 3 compute sum(age)`)
    expect(results).toHaveLength(2)
    expect(results[1].rows[0].c0).toBe(21 + 22 + 23)
  })

  it("cancels a running query", async () => {
    const q = await client.query(`waitfor delay '00:00:30'`)
    const running = q.execute()
    await new Promise((r) => setTimeout(r, 500))
    await q.cancel()
    await expect(running).rejects.toMatchObject({ sqlectronError: 'CANCELED_BY_USER' })
    // the pool's connection is usable again
    expect((await client.executeQuery('select 1 as one'))[0].rows).toEqual([{ c0: 1 }])
  })

  it("reads view and table scripts", async () => {
    await client.executeQuery(`if object_id('bks_v') is not null drop view bks_v`)
    await client.executeQuery(`create view bks_v as select id from ${T}`)
    try {
      expect((await client.listViews()).map((v) => v.name)).toContain('bks_v')
      expect((await client.getViewCreateScript('bks_v', schema))[0]).toMatch(/create view bks_v/i)
    } finally {
      await client.executeQuery(`drop view bks_v`)
    }
    expect(await client.getTableCreateScript(T, schema)).toMatch(/primary key \(\[id\]\)/)
  })

  it("streams a table for export", async () => {
    const { cursor, totalRows } = await client.selectTopStream(T, [{ field: 'id', dir: 'ASC' }], [], 10, schema)
    expect(totalRows).toBe(25)
    await cursor.start()
    const rows = []
    for (;;) {
      const chunk = await cursor.read()
      if (!chunk.length) break
      rows.push(...chunk)
    }
    expect(rows).toHaveLength(25)
    expect(rows[0][0]).toBe(1)
  })
})
