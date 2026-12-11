// Db2 query compiler: Postgres syntax with Db2 paging, RETURNING through
// data-change table references, and TRUNCATE ... IMMEDIATE.

/* eslint-disable */
const QueryCompiler_PG = require('knex/lib/dialects/postgres/query/pg-querycompiler')
const { columnize: columnize_ } = require('knex/lib/formatter/wrappingFormatter')
/* eslint-enable */

class QueryCompiler_Db2 extends QueryCompiler_PG {
  constructor(client, builder, formatter) {
    super(client, builder, formatter)
    this._defaultInsertValue = 'default'
    // Db2 has no "insert ... default values"; one DEFAULT per row is enough
    // for a table whose columns all have defaults.
    this._emptyInsertValue = 'values (default)'
  }

  truncate() {
    return `truncate table ${this.tableName} immediate`
  }

  // Db2 pages with OFFSET ... FETCH FIRST, so offset() writes both parts.
  limit() {
    return ''
  }

  offset() {
    const hasLimit = !!this.single.limit || this.single.limit === 0
    const parts = []
    if (this.single.offset) {
      parts.push(`offset ${this._getValueOrParameterFromAttribute('offset')} rows`)
    }
    if (hasLimit) {
      parts.push(`fetch first ${this._getValueOrParameterFromAttribute('limit')} rows only`)
    }
    return parts.join(' ')
  }

  insert() {
    const result = super.insert()
    if (result === '' || typeof result === 'string') return result
    const { sql, returning } = result
    return { sql: this._wrapReturning(sql, returning, 'final'), returning }
  }

  update() {
    const result = super.update()
    return { ...result, sql: this._wrapReturning(result.sql, result.returning, 'final') }
  }

  del() {
    const result = super.del()
    return { ...result, sql: this._wrapReturning(result.sql, result.returning, 'old') }
  }

  // Postgres appends RETURNING; super.insert() etc. call this, so return
  // nothing and let _wrapReturning add a data-change table reference.
  _returning() {
    return ''
  }

  // SELECT ... FROM FINAL TABLE (INSERT ...) is Db2's RETURNING.
  _wrapReturning(sql, returning, table) {
    if (!returning || !sql) return sql
    const columns = columnize_(returning, this.builder, this.client, this.bindingsHolder)
    return `select ${columns} from ${table} table (${sql})`
  }

  forUpdate() {
    return 'for update'
  }

  forShare() {
    return 'for read only with rs'
  }

  skipLocked() {
    return 'skip locked data'
  }

  noWait() {
    throw new Error('.noWait() is not supported by Db2')
  }

  columnInfo() {
    const column = this.single.columnInfo
    const schema = this.single.schema
    const table = this.client.customWrapIdentifier
      ? this.client.customWrapIdentifier(this.single.table, (s) => s)
      : this.single.table
    const bindings = [table]
    let sql =
      'select colname as "name", typename as "type", length as "maxLength", ' +
      'nulls as "nullable", default as "defaultValue" from syscat.columns where tabname = ?'
    if (schema) {
      sql += ' and tabschema = ?'
      bindings.push(schema)
    } else {
      sql += ' and tabschema = current schema'
    }
    return {
      sql,
      bindings,
      output(resp) {
        const out = resp.rows.reduce((columns, row) => {
          columns[row.name] = {
            type: row.type,
            maxLength: row.maxLength,
            nullable: row.nullable === 'Y',
            defaultValue: row.defaultValue,
          }
          return columns
        }, {})
        return (column && out[column]) || out
      },
    }
  }
}

module.exports = QueryCompiler_Db2
