import { describe, expect, it } from 'vitest'
import { buildColumnSearchQuery, buildColumnIndexQuery, matchColumnResults, indexColumnResults, ColumnSearchRequests } from '../../../../../src/lib/db/columnSearch'

describe('column metadata search', () => {
  it('indexes distinct schema and table pairs and removes duplicate columns', () => {
    const rows = [
      { schemaName: 'public', tableName: 'users', columnName: 'email', dataType: 'text' },
      { schemaName: 'public', tableName: 'users', columnName: 'email', dataType: 'text' },
      { schemaName: 'other', tableName: 'users', columnName: 'email', dataType: 'text' },
    ]
    const index = indexColumnResults(rows)
    expect(matchColumnResults(index, 'public', 'users')).toHaveLength(1)
    expect(matchColumnResults(index, 'other', 'users')).toHaveLength(1)
  })
  it.each(['postgresql', 'mysql', 'mariadb'])('searches metadata for %s without embedding SQL input', (dialect) => {
    const query = buildColumnSearchQuery(dialect, "café'_%")
    expect(query).toBeTruthy()
    expect(query).not.toContain("café'_%")
    expect(query.toLowerCase()).toContain('information_schema')
  })

  it('does not search unsupported databases or an empty term', () => {
    expect(buildColumnSearchQuery('sqlite', 'email')).toBeNull()
    expect(buildColumnSearchQuery('postgresql', '')).toBeNull()
  })

  it('uses the actual PostgreSQL type name for user-defined columns', () => {
    expect(buildColumnSearchQuery('postgresql', 'email')).toContain("WHEN c.data_type = 'USER-DEFINED'")
    expect(buildColumnSearchQuery('postgresql', 'email')).toContain('c.udt_name')
  })

  it('groups columns by schema and table without confusing identical names', () => {
    const rows = [
      { schemaName: 'public', tableName: 'users', columnName: 'email', dataType: 'text' },
      { schemaName: 'other', tableName: 'users', columnName: 'billing_email', dataType: 'text' },
    ]
    expect(matchColumnResults(rows, 'public', 'users').map(c => c.columnName)).toEqual(['email'])
    expect(matchColumnResults(rows, 'other', 'users').map(c => c.columnName)).toEqual(['billing_email'])
  })

  it('matches MySQL tables without a schema only in the selected database', () => {
    const rows = [{ schemaName: 'shop', tableName: 'users', columnName: 'email', dataType: 'text' }]
    expect(matchColumnResults(rows, undefined, 'users', 'shop')).toHaveLength(1)
    expect(matchColumnResults(rows, undefined, 'users', 'other')).toHaveLength(0)
  })

  it('discards old searches even when their responses arrive last', async () => {
    const requests = new ColumnSearchRequests()
    let resolveFirst: (value: string) => void
    const first = requests.run(() => new Promise<string>(resolve => { resolveFirst = resolve }))
    const second = requests.run(async () => 'new')
    expect(await second).toBe('new')
    resolveFirst('old')
    expect(await first).toBeUndefined()
  })

  it('invalidates a pending result when search is cleared', async () => {
    const requests = new ColumnSearchRequests()
    let resolve: (value: string) => void
    const pending = requests.run(() => new Promise<string>(done => { resolve = done }))
    requests.invalidate()
    resolve('old')
    expect(await pending).toBeUndefined()
  })

  it('ignores a failure from an obsolete search', async () => {
    const requests = new ColumnSearchRequests()
    let reject: (reason: Error) => void
    const pending = requests.run(() => new Promise<string>((_, fail) => { reject = fail }))
    requests.invalidate()
    reject(new Error('disconnected'))
    await expect(pending).resolves.toBeUndefined()
  })
  it.each(['postgresql', 'mysql', 'mariadb'])('builds an unfiltered column index query for %s', (dialect) => {
    const query = buildColumnIndexQuery(dialect)
    expect(query).not.toBeNull()
    expect(query.toLowerCase()).toContain('information_schema')
    for (const filter of ['strpos(', 'LOCATE(', 'decode(']) expect(query).not.toContain(filter)
    for (const column of ['schemaName', 'tableName', 'columnName', 'dataType']) expect(query).toContain(column)
  })

  it('includes materialized views in the postgresql column index', () => {
    expect(buildColumnIndexQuery('postgresql')).toContain("rel.relkind = 'm'")
  })

  it.each(['sqlite', 'cockroachdb', ''])('builds no column index query for %s', (dialect) => {
    expect(buildColumnIndexQuery(dialect)).toBeNull()
  })

  it('keeps the term search query unchanged', () => {
    expect(buildColumnSearchQuery('postgresql', 'email')).toMatchInlineSnapshot(`
      "SELECT c.table_schema AS "schemaName", c.table_name AS "tableName",
             c.column_name AS "columnName",
             CASE WHEN c.data_type = 'USER-DEFINED' THEN COALESCE(c.domain_name, c.udt_name)
                  ELSE c.data_type END AS "dataType"
      FROM information_schema.columns c
      WHERE c.table_schema NOT IN ('pg_catalog', 'information_schema')
        AND c.table_schema NOT LIKE 'pg_toast%'
        AND strpos(lower(c.column_name), lower(convert_from(decode('656d61696c', 'hex'), 'UTF8'))) > 0
      UNION ALL
      SELECT n.nspname, rel.relname, a.attname, pg_catalog.format_type(a.atttypid, a.atttypmod)
      FROM pg_catalog.pg_class rel
      JOIN pg_catalog.pg_namespace n ON n.oid = rel.relnamespace
      JOIN pg_catalog.pg_attribute a ON a.attrelid = rel.oid
      WHERE rel.relkind = 'm' AND a.attnum > 0 AND NOT a.attisdropped
        AND has_column_privilege(rel.oid, a.attnum, 'SELECT')
        AND strpos(lower(a.attname), lower(convert_from(decode('656d61696c', 'hex'), 'UTF8'))) > 0
      ORDER BY 1, 2, 3"
    `)
    expect(buildColumnSearchQuery('mysql', 'email')).toMatchInlineSnapshot(`
      "SELECT c.TABLE_SCHEMA AS schemaName, c.TABLE_NAME AS tableName,
             c.COLUMN_NAME AS columnName, c.COLUMN_TYPE AS dataType
      FROM information_schema.COLUMNS c
      WHERE c.TABLE_SCHEMA = DATABASE()
        AND LOCATE(LOWER(CONVERT(0x656d61696c USING utf8mb4)), LOWER(c.COLUMN_NAME)) > 0
      ORDER BY c.TABLE_NAME, c.ORDINAL_POSITION"
    `)
  })
})
