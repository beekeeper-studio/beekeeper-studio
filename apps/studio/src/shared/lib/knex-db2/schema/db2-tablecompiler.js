// Db2 table compiler: Postgres DDL with Db2's ALTER COLUMN, RENAME COLUMN
// and unique indexes.

/* eslint-disable */
const TableCompiler_PG = require('knex/lib/dialects/postgres/schema/pg-tablecompiler')
const { isObject } = require('knex/lib/util/is')
const { ignoringSqlState, DUPLICATE_OBJECT } = require('./ignore-sqlstate')
/* eslint-enable */

class TableCompiler_Db2 extends TableCompiler_PG {
  // Db2 refuses a primary key on a nullable column (SQL0542N), so primary key
  // columns are made NOT NULL, as other databases do implicitly.
  create(ifNot, like) {
    const keys = (this.grouped.alterTable || [])
      .filter((statement) => statement.method === 'primary')
      .flatMap((statement) => [].concat(statement.args[0] || []))
    for (const { builder } of this.grouped.columns || []) {
      if (builder && keys.includes(builder._args[0])) builder._modifiers.nullable = [false]
    }
    return super.create(ifNot, like)
  }

  renameColumn(from, to) {
    return this.pushQuery({
      sql: `alter table ${this.tableName()} rename column ${this.formatter.wrap(from)} to ${this.formatter.wrap(to)}`,
    })
  }

  createQuery(columns, ifNot, like) {
    if (like) {
      const sql = `create table ${this.tableName()} like ${this.tableNameLike()}`
      this.pushQuery({ sql: ifNot ? ignoringSqlState(sql, DUPLICATE_OBJECT) : sql })
      if (columns.sql.length) {
        this.pushQuery({
          sql: `alter table ${this.tableName()} ${columns.sql.map((c) => `add column ${c}`).join(' ')}`,
          bindings: columns.bindings,
        })
      }
      return
    }
    const sql = `create table ${this.tableName()} (${columns.sql.join(', ')}${this.primaryKeys() || ''}${this._addChecks()})`
    if (ifNot && columns.bindings.length) {
      throw new Error('Db2 cannot create a table "if not exists" with bound defaults')
    }
    this.pushQuery({ sql: ifNot ? ignoringSqlState(sql, DUPLICATE_OBJECT) : sql, bindings: columns.bindings })
    if (Object.prototype.hasOwnProperty.call(this.single, 'comment')) this.comment(this.single.comment)
  }

  // ALTER COLUMN in Db2 spelling: SET DATA TYPE, no USING clause.
  _addColumn(col) {
    const table = this.tableName()
    const type = col.getColumnType()
    const name = this.client.wrapIdentifier(col.getColumnName(), col.columnBuilder.queryContext())
    const alter = (action) => this.pushQuery({ sql: `alter table ${table} alter column ${name} ${action}`, bindings: [] })

    alter('drop default')
    const { alterNullable, alterType } = col.columnBuilder
    if (alterNullable) alter('drop not null')
    if (alterType) alter(`set data type ${type}`)
    const defaultTo = col.modified['defaultTo']
    if (defaultTo) alter(`set ${col.defaultTo.apply(col, defaultTo)}`)
    if (alterNullable) {
      const nullable = col.modified['nullable']
      if (nullable && nullable[0] === false) alter('set not null')
    }
  }

  comment(comment) {
    const text = comment ? `'${String(comment).replace(/'/g, "''")}'` : "''"
    this.pushQuery(`comment on table ${this.tableName()} is ${text}`)
  }

  // A unique constraint needs NOT NULL columns in Db2; a unique index does
  // not, which matches what knex users expect from other databases.
  unique(columns, indexName) {
    let predicate
    if (isObject(indexName)) ({ indexName, predicate } = indexName)
    if (predicate) throw new Error('Db2 cannot create a partial unique index')
    const name = indexName ? this.formatter.wrap(indexName) : this._indexCommand('unique', this.tableNameRaw, columns)
    this.pushQuery(`create unique index ${this._qualifiedIndex(name)} on ${this.tableName()} (${this.formatter.columnize(columns)})`)
  }

  index(columns, indexName, options) {
    const name = indexName ? this.formatter.wrap(indexName) : this._indexCommand('index', this.tableNameRaw, columns)
    let unique = false
    if (isObject(options)) {
      if (options.predicate) throw new Error('Db2 cannot create a partial index')
      unique = typeof options.indexType === 'string' && options.indexType.toLowerCase() === 'unique'
    }
    this.pushQuery(
      `create${unique ? ' unique' : ''} index ${this._qualifiedIndex(name)} on ${this.tableName()} (${this.formatter.columnize(columns)})`,
    )
  }

  dropIndex(columns, indexName) {
    const name = indexName ? this.formatter.wrap(indexName) : this._indexCommand('index', this.tableNameRaw, columns)
    this.pushQuery(`drop index ${this._qualifiedIndex(name)}`)
  }

  dropUnique(columns, indexName) {
    const name = indexName ? this.formatter.wrap(indexName) : this._indexCommand('unique', this.tableNameRaw, columns)
    this.pushQuery(`drop index ${this._qualifiedIndex(name)}`)
  }

  // Indexes live in a schema of their own; put them in the table's.
  _qualifiedIndex(wrappedName) {
    return this.schemaNameRaw ? `${this.formatter.wrap(this.schemaNameRaw)}.${wrappedName}` : wrappedName
  }
}

module.exports = TableCompiler_Db2
