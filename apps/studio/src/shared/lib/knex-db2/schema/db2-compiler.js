// Db2 schema compiler: catalog lookups in SYSCAT, IF EXISTS through
// compound statements, and DROP SCHEMA ... RESTRICT.

/* eslint-disable */
const SchemaCompiler_PG = require('knex/lib/dialects/postgres/schema/pg-compiler')
const { ignoringSqlState, UNDEFINED_OBJECT, DUPLICATE_OBJECT } = require('./ignore-sqlstate')
/* eslint-enable */

class SchemaCompiler_Db2 extends SchemaCompiler_PG {
  hasTable(tableName) {
    const bindings = [tableName]
    let sql = 'select tabname from syscat.tables where tabname = ?'
    if (this.schema) {
      sql += ' and tabschema = ?'
      bindings.push(this.schema)
    } else {
      sql += ' and tabschema = current schema'
    }
    this.pushQuery({ sql, bindings, output: (resp) => resp.rows.length > 0 })
  }

  hasColumn(tableName, columnName) {
    const bindings = [tableName, columnName]
    let sql = 'select colname from syscat.columns where tabname = ? and colname = ?'
    if (this.schema) {
      sql += ' and tabschema = ?'
      bindings.push(this.schema)
    } else {
      sql += ' and tabschema = current schema'
    }
    this.pushQuery({ sql, bindings, output: (resp) => resp.rows.length > 0 })
  }

  renameTable(from, to) {
    this.pushQuery(`rename table ${this.qualifiedTableName(from)} to ${this.formatter.wrap(to)}`)
  }

  createSchemaIfNotExists(schemaName) {
    this.pushQuery(ignoringSqlState(`create schema ${this.formatter.wrap(schemaName)}`, DUPLICATE_OBJECT))
  }

  dropSchema(schemaName, cascade = false) {
    if (cascade) throw new Error('Db2 cannot drop a schema with cascade; drop its objects first')
    this.pushQuery(`drop schema ${this.formatter.wrap(schemaName)} restrict`)
  }

  dropSchemaIfExists(schemaName, cascade = false) {
    if (cascade) throw new Error('Db2 cannot drop a schema with cascade; drop its objects first')
    this.pushQuery(
      ignoringSqlState(`drop schema ${this.formatter.wrap(schemaName)} restrict`, UNDEFINED_OBJECT),
    )
  }

  dropTableIfExists(tableName) {
    this.pushQuery(ignoringSqlState(`drop table ${this.qualifiedTableName(tableName)}`, UNDEFINED_OBJECT))
  }

  _dropView(viewName, ifExists, materialized) {
    const sql = `drop ${materialized ? 'table' : 'view'} ${this.qualifiedTableName(viewName)}`
    this.pushQuery(ifExists ? ignoringSqlState(sql, UNDEFINED_OBJECT) : sql)
  }

  renameView() {
    throw new Error('Db2 cannot rename a view; drop it and create it again')
  }

  refreshMaterializedView(viewName) {
    this.pushQuery(`refresh table ${this.qualifiedTableName(viewName)}`)
  }
}

module.exports = SchemaCompiler_Db2
