// Knex client for IBM Db2 (LUW), backed by the pure TypeScript better-db2
// driver. Db2 SQL is close enough to Postgres (double-quoted identifiers,
// ALTER COLUMN, standard joins) that the Postgres compilers are the base;
// the Db2 classes override what differs.
//
// Beekeeper uses it to generate SQL without a connection (SqlGenerator,
// table edits, imports). With `connection` set it also runs queries, which
// the integration tests use to set up their tables.

/* eslint-disable */
const Client_PG = require('knex/lib/dialects/postgres');
const map = require('lodash/map');
const { makeEscape } = require('knex/lib/util/string');
const QueryCompiler_Db2 = require('./query/db2-querycompiler');
const ColumnCompiler_Db2 = require('./schema/db2-columncompiler');
const TableCompiler_Db2 = require('./schema/db2-tablecompiler');
const SchemaCompiler_Db2 = require('./schema/db2-compiler');
const ViewCompiler_Db2 = require('./schema/db2-viewcompiler');
/* eslint-enable */

/** Db2 has no BEGIN statement: a unit of work starts with autocommit off. */
const TRANSACTION_CONTROL = /^\s*(BEGIN|COMMIT|ROLLBACK)\s*;?\s*$/i

class Client_Db2 extends Client_PG {
  queryCompiler(builder, formatter) {
    return new QueryCompiler_Db2(this, builder, formatter)
  }

  columnCompiler(...args) {
    return new ColumnCompiler_Db2(this, ...args)
  }

  schemaCompiler(...args) {
    return new SchemaCompiler_Db2(this, ...args)
  }

  tableCompiler(...args) {
    return new TableCompiler_Db2(this, ...args)
  }

  viewCompiler(...args) {
    return new ViewCompiler_Db2(this, ...args)
  }

  _driver() {
    // Only loaded when knex is given a connection, which never happens in the
    // renderer: there knex only generates SQL.
    return require('better-db2')
  }

  // `?` markers stay as they are: Db2 takes them natively.
  positionBindings(sql) {
    return sql
  }

  async acquireRawConnection() {
    const { host, port, database, user, password, ssl, ...rest } = this.connectionSettings
    const connection = await this.driver.connect({ host, port, database, user, password, ssl, ...rest })
    if (!this.version) this.version = connection.server.version
    return connection
  }

  async destroyRawConnection(connection) {
    await connection.close()
  }

  validateConnection(connection) {
    return !connection.closed
  }

  async checkVersion(connection) {
    return connection.server.version
  }

  setSchemaSearchPath() {
    return Promise.resolve(true)
  }

  _stream() {
    throw new Error('knex streams are not supported by the Db2 client')
  }

  async _query(connection, obj) {
    if (!obj.sql) throw new Error('The query is empty')
    const control = TRANSACTION_CONTROL.exec(obj.sql)
    if (control) {
      const word = control[1].toUpperCase()
      if (word === 'BEGIN') {
        await connection.setAutocommit(false)
      } else {
        await (word === 'COMMIT' ? connection.commit() : connection.rollback())
        await connection.setAutocommit(true)
      }
      obj.response = { rows: [], columns: [], rowCount: 0 }
      return obj
    }
    obj.response = await connection.query(obj.sql, obj.bindings || [])
    return obj
  }

  processResponse(obj, runner) {
    const resp = obj.response
    if (obj.output) return obj.output.call(runner, resp)
    if (obj.method === 'raw') return resp
    if (obj.returning) return resp.rows
    switch (obj.method) {
      case 'select':
        return resp.rows
      case 'first':
        return resp.rows[0]
      case 'pluck':
        return map(resp.rows, obj.pluck)
      case 'insert':
        return []
      case 'del':
      case 'update':
      case 'counter':
        return resp.rowCount
      default:
        return resp
    }
  }

  async cancelQuery(connectionToKill) {
    connectionToKill.cancel()
  }
}

/** A Db2 string literal: quotes doubled, nothing else escaped. */
function escapeDb2String(str) {
  return `'${str.replace(/'/g, "''")}'`
}

Object.assign(Client_Db2.prototype, {
  dialect: 'db2',
  driverName: 'better-db2',
  canCancelQuery: true,

  _escapeBinding: makeEscape({
    escapeString: escapeDb2String,
    // A binary string constant, which Db2 assigns to BINARY, VARBINARY, BLOB
    // and FOR BIT DATA columns.
    escapeBuffer(buffer) {
      return `BX'${buffer.toString('hex').toUpperCase()}'`
    },
    escapeObject(val, prepareValue, ctx) {
      if (val && typeof val.toSQL === 'function') return val.toSQL(ctx)
      return escapeDb2String(JSON.stringify(val))
    },
  }),
})

export { escapeDb2String }
export default Client_Db2
