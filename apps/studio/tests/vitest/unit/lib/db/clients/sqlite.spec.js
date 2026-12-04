import { describe, it, expect } from "vitest"
import knex from 'knex'
import { SqliteClient } from "@/lib/db/clients/sqlite"

describe("SQLite UNIT test (no connection)", () => {
  it("Should build alter table statements", async () => {
    const input = {
      table: 'foo',
      alterations: [
        {
          columnName: 'a',
          changeType: 'columnName',
          newValue: 'b'
        },
        {
          columnName: 'c',
          changeType: 'columnName',
          newValue: 'd'
        }
      ]
    }

    const client = new SqliteClient(null, null);
    const result = await client.alterTableSql(input)
    const expected = 'ALTER TABLE "foo" RENAME COLUMN "a" TO "b";ALTER TABLE "foo" RENAME COLUMN "c" TO "d";'
    expect(result).toBe(expected);
    await client.disconnect()
  })

  it("Should update every changed column of a row in one statement", async () => {
    const client = new SqliteClient(null, null);
    const executed = []
    client.driverExecuteSingle = async (query, options) => {
      executed.push({ query, params: options?.params })
      return { rows: query.startsWith('select') ? [{ id: 1 }] : [] }
    }

    await client.updateValues({}, [
      { table: 'users', column: 'name', value: 'ada', primaryKeys: [{ column: 'id', value: 1 }] },
      { table: 'users', column: 'active', value: true, primaryKeys: [{ column: 'id', value: 1 }] },
      { table: 'users', column: 'name', value: 'grace', primaryKeys: [{ column: 'id', value: 2 }] },
    ])

    const updates = executed.filter(({ query }) => query.startsWith('UPDATE'))
    expect(updates.map(({ query }) => query)).toEqual([
      'UPDATE "users" SET "name" = ?, "active" = ? WHERE "id" = ?',
      'UPDATE "users" SET "name" = ? WHERE "id" = ?',
    ])
    expect(updates.map(({ params }) => params)).toEqual([['ada', 1, 1], ['grace', 2]])
    await client.disconnect()
  })

  it("Should fail the save instead of silently dropping an update that hit no row", async () => {
    const client = new SqliteClient(null, null);
    client.driverExecuteSingle = async (query) => {
      return { rows: query.startsWith('select') ? [] : [] }
    }

    await expect(client.updateValues({}, [
      { table: 'users', column: 'name', value: 'ada', primaryKeys: [{ column: 'id', value: 404 }] },
    ])).rejects.toThrow(/No row matched the update on users/)
    await client.disconnect()
  })

  it("Should apply every changed column of a row against a real database", async () => {
    const db = knex({ client: 'better-sqlite3', connection: { filename: ':memory:' }, useNullAsDefault: true })
    await db.raw('create table users (id integer primary key, name text, email text)')
    await db.raw("insert into users (id, name, email) values (1, 'ada', 'old@example.com')")

    const client = new SqliteClient(null, null)
    client.driverExecuteSingle = async (query, options) => {
      const rows = await db.raw(query, options?.params)
      return { rows: Array.isArray(rows) ? rows : [] }
    }

    const results = await client.updateValues({}, [
      { table: 'users', column: 'name', value: 'grace', primaryKeys: [{ column: 'id', value: 1 }] },
      { table: 'users', column: 'email', value: 'grace@example.com', primaryKeys: [{ column: 'id', value: 1 }] },
    ])

    expect(await db('users').where({ id: 1 }).first()).toEqual({
      id: 1,
      name: 'grace',
      email: 'grace@example.com',
    })
    // one result per change, so callers can still line them up with the updates
    expect(results).toHaveLength(2)
    expect(results[0]).toEqual({ id: 1, name: 'grace', email: 'grace@example.com' })
    expect(results[1]).toEqual(results[0])
    await db.destroy()
    await client.disconnect()
  })
})
