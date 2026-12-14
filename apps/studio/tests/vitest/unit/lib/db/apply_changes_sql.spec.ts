import knex from 'knex'
import {
  buildUpdateQueries,
  buildSelectQueriesFromUpdates,
  buildRowUpdateStatement,
  applyChangesSql,
  executeRowUpdates,
  groupUpdatesByRow,
} from '@/lib/db/clients/utils'

const UPDATE = (id: number, column: string, value: any, table = 'users') => ({
  table,
  column,
  value,
  primaryKeys: [{ column: 'id', value: id }],
})

function client() {
  return knex({ client: 'better-sqlite3', connection: { filename: ':memory:' }, useNullAsDefault: true })
}

describe('buildUpdateQueries', () => {
  it('groups all column updates of a row into a single UPDATE', () => {
    const queries = buildUpdateQueries(client(), [
      UPDATE(1, 'name', 'ada'),
      UPDATE(1, 'email', 'ada@example.com'),
      UPDATE(1, 'active', true),
    ])

    expect(queries).toHaveLength(1)
    expect(queries[0]).toMatch(/^update `users` set .* where `id` = 1$/)
    expect(queries[0]).toContain('`name` = \'ada\'')
    expect(queries[0]).toContain('`email` = \'ada@example.com\'')
    expect(queries[0]).toContain('`active` = true')
  })

  it('keeps updates for different rows separate', () => {
    const queries = buildUpdateQueries(client(), [
      UPDATE(1, 'name', 'ada'),
      UPDATE(2, 'name', 'grace'),
    ])

    expect(queries).toHaveLength(2)
    expect(queries[0]).toContain('where `id` = 1')
    expect(queries[1]).toContain('where `id` = 2')
  })

  it('keeps updates for different tables separate', () => {
    const queries = buildUpdateQueries(client(), [
      UPDATE(1, 'name', 'ada', 'users'),
      UPDATE(1, 'name', 'ada', 'archived_users'),
    ])

    expect(queries).toHaveLength(2)
  })

  it('groups by the whole composite primary key', () => {
    const composite = (a: number, b: number) => ({
      table: 'memberships',
      column: 'role',
      value: 'owner',
      primaryKeys: [
        { column: 'org_id', value: a },
        { column: 'user_id', value: b },
      ],
    })

    const queries = buildUpdateQueries(client(), [composite(1, 2), composite(1, 2), composite(1, 3)])

    expect(queries).toHaveLength(2)
    expect(queries[0]).toContain('where `org_id` = 1 and `user_id` = 2')
    expect(queries[1]).toContain('where `org_id` = 1 and `user_id` = 3')
  })

  it('keeps the last value when the same column is updated twice for a row', () => {
    const queries = buildUpdateQueries(client(), [UPDATE(1, 'name', 'ada'), UPDATE(1, 'name', 'grace')])

    expect(queries).toHaveLength(1)
    expect(queries[0]).toContain('`name` = \'grace\'')
    expect(queries[0]).not.toContain('ada')
  })

  it('returns no queries for an empty update list', () => {
    expect(buildUpdateQueries(client(), [])).toEqual([])
  })

  it('keeps one select per update so results stay aligned with them', () => {
    const selects = buildSelectQueriesFromUpdates(client(), [
      UPDATE(1, 'name', 'ada'),
      UPDATE(1, 'email', 'ada@example.com'),
    ])

    expect(selects).toHaveLength(2)
    expect(selects[0]).toMatch(/^select \* from `users` where `id` = 1$/)
    expect(selects[1]).toMatch(/^select \* from `users` where `id` = 1$/)
  })

  it('keeps the schema qualifier when the update carries one', () => {
    const queries = buildUpdateQueries(client(), [
      { ...UPDATE(1, 'name', 'ada'), schema: 'shop' },
    ])

    expect(queries).toHaveLength(1)
    expect(queries[0]).toMatch(/^update `shop`\.`users` set /)
  })

  it('escapes a primary key column that knex would read as a parameter', () => {
    const update = {
      table: 'users',
      column: 'name',
      value: 'ada',
      primaryKeys: [{ column: 'id?', value: 1 }],
    }

    expect(buildUpdateQueries(client(), [update])[0]).toMatch(/where `id\?` = 1$/)
    expect(buildSelectQueriesFromUpdates(client(), [update])[0]).toMatch(/where `id\?` = 1$/)
  })

  it('reads a row back with its schema qualifier', () => {
    const selects = buildSelectQueriesFromUpdates(client(), [
      { ...UPDATE(1, 'name', 'ada'), schema: 'shop' },
    ])

    expect(selects[0]).toMatch(/^select \* from `shop`\.`users` where `id` = 1$/)
  })

  it('refuses to build an update without primary key values', () => {
    expect(() => buildRowUpdateStatement(
      {
        table: 'users',
        columns: [{ column: 'name', value: 'ada', update: UPDATE(1, 'name', 'ada') as any }],
        where: {},
      },
      { wrapIdentifier: (identifier: string) => `"${identifier}"` }
    )).toThrow(/without primary key values/)
  })

  it('refuses to build an update without columns to update', () => {
    expect(() => buildRowUpdateStatement(
      { table: 'users', columns: [], where: { id: 1 } },
      { wrapIdentifier: (identifier: string) => `"${identifier}"` }
    )).toThrow(/without columns to update/)
  })

  it('matches a null primary key value instead of comparing it with =', () => {
    const { query, params } = buildRowUpdateStatement(
      {
        table: 'users',
        columns: [{ column: 'name', value: 'ada', update: UPDATE(1, 'name', 'ada') as any }],
        where: { id: null },
      },
      { wrapIdentifier: (identifier: string) => `"${identifier}"` }
    )

    expect(query).toBe('UPDATE "users" SET "name" = ? WHERE "id" is null')
    expect(params).toEqual(['ada'])
  })

  it('refuses an undefined primary key value', () => {
    expect(() => buildRowUpdateStatement(
      {
        table: 'users',
        columns: [{ column: 'name', value: 'ada', update: UPDATE(1, 'name', 'ada') as any }],
        where: { id: undefined },
      },
      { wrapIdentifier: (identifier: string) => `"${identifier}"` }
    )).toThrow(/undefined primary key value for id/)
  })

  it('refuses to build a knex update without primary key values', () => {
    expect(() => buildUpdateQueries(client(), [
      { table: 'users', column: 'name', value: 'ada', primaryKeys: [] },
    ])).toThrow(/without primary key values/)
  })

  it('refuses to group a primary key value it cannot compare', () => {
    const cyclic: any = { id: 1 }
    cyclic.self = cyclic

    expect(() => groupUpdatesByRow([
      { table: 'users', column: 'name', value: 'ada', primaryKeys: [{ column: 'id', value: cyclic }] },
    ])).toThrow(/unserializable primary key value/)
  })

  it('groups a binary primary key a driver wraps in its own type', () => {
    // DuckDB's transcoder replaces a Uint8Array key with a DuckDBBlobValue,
    // which keeps the bytes in `bytes` and adds a toSQL method.
    const blob = (bytes: number[]) => ({ bytes: new Uint8Array(bytes), toSQL: () => 'blob' })
    const update = (key: any, column: string, value: string) => ({
      table: 'files',
      column,
      value,
      primaryKeys: [{ column: 'id', value: key }],
    })

    expect(groupUpdatesByRow([
      update(blob([1, 2]), 'name', 'a'),
      update(blob([1, 2]), 'size', '1'),
      update(blob([3, 4]), 'name', 'b'),
    ])).toHaveLength(2)
  })
})

describe('applyChangesSql', () => {
  it('emits one UPDATE statement per changed row', () => {
    const sql = applyChangesSql(
      {
        updates: [UPDATE(1, 'name', 'ada'), UPDATE(1, 'email', 'ada@example.com')],
      } as any,
      client()
    )

    expect(sql.split(';').filter((s) => s.trim())).toHaveLength(1)
  })

  it('applies every column of a row in one statement', async () => {
    const db = client()
    await db.raw('create table users (id integer primary key, name text, email text)')
    await db.raw("insert into users (id, name, email) values (1, 'ada', 'old@example.com')")

    const sql = applyChangesSql(
      {
        updates: [UPDATE(1, 'name', 'grace'), UPDATE(1, 'email', 'grace@example.com')],
      } as any,
      db
    )
    await db.raw(sql)

    const row = await db('users').where({ id: 1 }).first()
    expect(row).toEqual({ id: 1, name: 'grace', email: 'grace@example.com' })
    await db.destroy()
  })
})

describe('executeRowUpdates', () => {
  const wrapIdentifier = (identifier: string) => `"${identifier}"`

  it('sends one UPDATE per row and reads it back once', async () => {
    const executed: { query: string, params: unknown[] }[] = []
    const results = await executeRowUpdates(
      [UPDATE(1, 'name', 'ada'), UPDATE(1, 'email', 'ada@example.com'), UPDATE(2, 'name', 'grace')],
      {
        wrapIdentifier,
        execute: async (query, params) => {
          executed.push({ query, params })
          const rows = query.startsWith('select') ? [{ id: params[0], changed: true }] : undefined
          return { rows }
        },
      }
    )

    expect(executed.map(({ query }) => query)).toEqual([
      'UPDATE "users" SET "name" = ?, "email" = ? WHERE "id" = ?',
      'select * from "users" where "id" = ?',
      'UPDATE "users" SET "name" = ? WHERE "id" = ?',
      'select * from "users" where "id" = ?',
    ])
    // one result per change, in the order the caller passed the updates in
    expect(results).toEqual([
      { id: 1, changed: true },
      { id: 1, changed: true },
      { id: 2, changed: true },
    ])
  })

  it('keeps a result for a column that was edited twice', async () => {
    const executed: string[] = []
    const results = await executeRowUpdates(
      [UPDATE(1, 'name', 'ada'), UPDATE(1, 'name', 'grace')],
      {
        wrapIdentifier,
        execute: async (query) => {
          executed.push(query)
          return { rows: query.startsWith('select') ? [{ id: 1, name: 'grace' }] : undefined }
        },
      }
    )

    // the last write wins in the statement, both updates still get the row back
    expect(executed[0]).toBe('UPDATE "users" SET "name" = ? WHERE "id" = ?')
    expect(results).toEqual([{ id: 1, name: 'grace' }, { id: 1, name: 'grace' }])
  })

  it('fails the save when a row no longer matches instead of dropping it silently', async () => {
    await expect(executeRowUpdates([UPDATE(9, 'name', 'nobody')], {
      wrapIdentifier,
      execute: async () => ({ rows: [] }),
    })).rejects.toThrow(/No row matched the update on users/)
  })

  it('reads a row back under the key an edit gave it', async () => {
    const executed: string[] = []
    const results = await executeRowUpdates([UPDATE(1, 'id', 2)], {
      wrapIdentifier,
      execute: async (query, params) => {
        executed.push(query)
        return query.startsWith('select') && params.includes(2) ? { rows: [{ id: 2 }] } : { rows: [] }
      },
    })

    expect(results).toEqual([{ id: 2 }])
    expect(executed.filter((query) => query.startsWith('select'))).toHaveLength(2)
  })

  it('fails when an edit changes the key and no row exists under either key', async () => {
    await expect(executeRowUpdates([UPDATE(1, 'id', 2)], {
      wrapIdentifier,
      execute: async () => ({ rows: [] }),
    })).rejects.toThrow(/No row matched the update on users/)
  })

  it('treats missing updates like an empty list', async () => {
    expect(await executeRowUpdates(undefined as any, {
      wrapIdentifier,
      execute: async () => ({ rows: [] }),
    })).toEqual([])
  })
})
