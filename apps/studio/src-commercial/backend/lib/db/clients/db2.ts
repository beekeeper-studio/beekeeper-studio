import { readFileSync } from 'fs';
import _ from 'lodash';
import knexlib from 'knex';
import { createPool } from 'better-db2';
import type { ColumnDescriptor, ConnectOptions, Connection, Pool, QueryResult as Db2QueryResult } from 'better-db2';
import { IDbConnectionServer } from '@/lib/db/backendTypes';
import { BasicDatabaseClient, NoOpContextProvider } from '@/lib/db/clients/BasicDatabaseClient';
import {
  BksField,
  CancelableQuery,
  DatabaseEntity,
  DatabaseFilterOptions,
  ExtendedTableColumn,
  FieldDescriptor,
  FilterOptions,
  ImportFuncOptions,
  NgQueryResult,
  OrderBy,
  PrimaryKeyColumn,
  Routine,
  SchemaFilterOptions,
  StreamResults,
  SupportedFeatures,
  TableChanges,
  TableColumn,
  TableFilter,
  TableIndex,
  TableOrView,
  TableProperties,
  TableResult,
  TableTrigger,
  TableUpdateResult,
} from '@/lib/db/models';
import { DatabaseElement, IDbConnectionDatabase } from '@/lib/db/types';
import {
  buildDeleteQueries,
  buildFilterString,
  buildInsertQueries,
  buildSelectQueriesFromUpdates,
  buildUpdateQueries,
  errorMessages,
} from '@/lib/db/clients/utils';
import { createCancelablePromise } from '@/common/utils';
import { errors } from '@/lib/errors';
import BksConfig from '@/common/bksConfig';
import { Db2Data as D } from '@shared/lib/dialects/db2';
import { AlterTableSpec } from '@shared/lib/dialects/models';
import { Db2ChangeBuilder } from '@shared/lib/sql/change_builder/Db2ChangeBuilder';
import { ChangeBuilderBase } from '@shared/lib/sql/change_builder/ChangeBuilderBase';
import { GenericBinaryTranscoder } from '@/lib/db/serialization/transcoders';
import Client_Db2 from '@shared/lib/knex-db2';
import { IdentifyResult } from 'sql-query-identifier/lib/defines';
import { Options as IdentifyOptions } from 'sql-query-identifier';
import rawLog from '@bksLogger';
import { Db2Cursor } from './db2/Db2Cursor';
import {
  columnsSql,
  foreignKeyColumnsSql,
  indexesSql,
  primaryKeysSql,
  routineParamsSql,
  routinesSql,
  systemSchemas,
  tablesSql,
  triggersSql,
} from './db2/scripts';

const log = rawLog.scope('db2');

/** One statement's result, rows as arrays in column order. */
interface Db2Result {
  columns: { name: string, type?: string }[]
  rows: unknown[][]
  arrayMode: true
  rowCount: number
  statement?: IdentifyResult
  /** Every result set of a CALL, the first one's rows are `rows`. */
  resultSets?: { columns: ColumnDescriptor[], rows: unknown[][] }[]
}

interface ExecuteOptions {
  connection?: Connection
  tabId?: number
  params?: unknown[]
  signal?: AbortSignal
  statements?: IdentifyResult[]
}

const binaryTypes = ['BLOB', 'BINARY', 'VARBINARY', 'CHAR FOR BIT DATA', 'VARCHAR FOR BIT DATA']

/** Statements that end a Db2 unit of work when run as SQL text. */
const TRANSACTION_END = /^\s*(COMMIT|ROLLBACK)(\s+WORK)?\s*$/i

/** An anonymous SQL PL block (BEGIN ... END), not BEGIN TRANSACTION/WORK. */
const COMPOUND_BLOCK = /^\s*BEGIN(?!\s+(TRANSACTION|WORK|TRAN)\b)(\s|$)/i

export class Db2Client extends BasicDatabaseClient<Db2Result, Connection> {
  pool: Pool
  private serverVersion: string
  private currentSchema: string
  transcoders = [GenericBinaryTranscoder]

  constructor(server: IDbConnectionServer, database: IDbConnectionDatabase) {
    super(knexlib({ client: Client_Db2 as any }), NoOpContextProvider, server, database)
    // sql-query-identifier has no Db2 dialect; generic splits SQL PL
    // procedures and triggers at the right END.
    this.dialect = 'generic'
    this.readOnlyMode = server?.config?.readOnlyMode || false
    this.createUpsertFunc = (table, data, primaryKeys) =>
      this.upsertSql(table, data as Record<string, unknown>[], primaryKeys)
  }

  // Connection ***************************************************************

  async connect(): Promise<void> {
    await super.connect()
    if (!this.database.database) {
      throw new Error('Default Database is required for Db2 connections')
    }
    this.pool = createPool(this.connectOptions(), {
      max: BksConfig.db.db2?.maxConnections ?? BksConfig.db.default.maxConnections,
    })
    try {
      await this.pool.use(async (conn) => {
        const { server } = conn
        this.serverVersion = `Db2 ${server.product === 'LUW' ? 'LUW' : server.product} ${server.version}`
        const { rows } = await conn.query('VALUES CURRENT SCHEMA', [], { rowMode: 'array' })
        this.currentSchema = String(rows[0][0]).trim()
      })
    } catch (err) {
      await this.pool.close().catch(() => undefined)
      this.pool = undefined
      throw err
    }
  }

  async disconnect(): Promise<void> {
    await this.pool?.close()
    this.pool = undefined
    await super.disconnect()
  }

  private connectOptions(): ConnectOptions {
    const { config } = this.server
    const options: ConnectOptions = {
      host: this.server.sshTunnel ? config.localHost : config.host,
      port: Number(this.server.sshTunnel ? config.localPort : config.port) || 50000,
      database: this.database.database,
      user: config.user,
      password: config.password,
      clientInfo: { application: 'Beekeeper Studio' },
      // Ask the server for readable error text (Db2 LUW only).
      serverMessages: true,
    }
    if (config.ssl) {
      const files = {
        ca: config.sslCaFile ? readFileSync(config.sslCaFile) : undefined,
        cert: config.sslCertFile ? readFileSync(config.sslCertFile) : undefined,
        key: config.sslKeyFile ? readFileSync(config.sslKeyFile) : undefined,
      }
      const anyFile = files.ca || files.cert || files.key
      options.ssl = {
        ..._.omitBy(files, _.isNil),
        // Same rule as the other clients: without files the certificate is
        // not checked, with files the "reject unauthorized" setting applies.
        rejectUnauthorized: anyFile ? config.sslRejectUnauthorized : false,
        // Through an SSH tunnel the certificate still names the real host.
        servername: this.server.sshTunnel ? config.host : undefined,
      }
    }
    return options
  }

  // Metadata *****************************************************************

  getBuilder(table: string, schema?: string): ChangeBuilderBase {
    return new Db2ChangeBuilder(table, schema)
  }

  async supportedFeatures(): Promise<SupportedFeatures> {
    return {
      customRoutines: true,
      comments: true,
      properties: true,
      partitions: false,
      editPartitions: false,
      backups: false,
      backDirFormat: false,
      restore: false,
      indexNullsNotDistinct: false,
      transactions: true,
      filterTypes: ['standard'],
    }
  }

  async versionString(): Promise<string> {
    return this.serverVersion
  }

  async defaultSchema(): Promise<string> {
    return this.currentSchema
  }

  async listDatabases(_filter?: DatabaseFilterOptions): Promise<string[]> {
    // A Db2 connection reaches one database; others need a connection of
    // their own.
    // SELECT, not VALUES, so read-only mode lets it through.
    const rows = await this.select('SELECT CURRENT SERVER FROM SYSIBM.SYSDUMMY1')
    return rows.map((r) => String(Object.values(r)[0]).trim())
  }

  async listSchemas(filter?: SchemaFilterOptions): Promise<string[]> {
    const rows = await this.select(`SELECT TRIM(SCHEMANAME) AS "name" FROM SYSCAT.SCHEMATA ORDER BY SCHEMANAME`)
    let names = rows.map((r) => r.name as string).filter((n) => !systemSchemas.includes(n))
    if (filter?.only?.length) names = names.filter((n) => filter.only.includes(n))
    if (filter?.ignore?.length) names = names.filter((n) => !filter.ignore.includes(n))
    return names
  }

  async listTables(filter?: FilterOptions): Promise<TableOrView[]> {
    return await this.listEntities(['T'], 'table', filter)
  }

  async listViews(filter?: FilterOptions): Promise<TableOrView[]> {
    return await this.listEntities(['V'], 'view', filter)
  }

  async listMaterializedViews(filter?: FilterOptions): Promise<TableOrView[]> {
    return await this.listEntities(['S'], 'materialized-view', filter)
  }

  private async listEntities(types: string[], entityType: TableOrView['entityType'], filter?: FilterOptions): Promise<TableOrView[]> {
    const where = [`TYPE IN (${types.map((t) => `'${t}'`).join(', ')})`]
    const params: unknown[] = []
    if (filter?.schema) {
      where.push('TABSCHEMA = ?')
      params.push(filter.schema)
    } else {
      where.push(`TABSCHEMA NOT IN (${systemSchemas.map(() => '?').join(', ')})`)
      params.push(...systemSchemas)
    }
    if (filter?.only?.length) {
      where.push(`TABNAME IN (${filter.only.map(() => '?').join(', ')})`)
      params.push(...filter.only)
    }
    if (filter?.ignore?.length) {
      where.push(`TABNAME NOT IN (${filter.ignore.map(() => '?').join(', ')})`)
      params.push(...filter.ignore)
    }
    const rows = await this.select(`${tablesSql} WHERE ${where.join(' AND ')} ORDER BY TABSCHEMA, TABNAME`, params)
    return rows.map((r) => ({ schema: r.schema as string, name: r.name as string, entityType }))
  }

  async listTableColumns(table?: string, schema?: string): Promise<ExtendedTableColumn[]> {
    const where: string[] = []
    const params: unknown[] = []
    if (table) {
      where.push('c.TABNAME = ?')
      params.push(table)
      where.push('c.TABSCHEMA = ?')
      params.push(schema || this.currentSchema)
    } else if (schema) {
      where.push('c.TABSCHEMA = ?')
      params.push(schema)
    } else {
      where.push(`c.TABSCHEMA NOT IN (${systemSchemas.map(() => '?').join(', ')})`)
      params.push(...systemSchemas)
    }
    const rows = await this.select(`${columnsSql} WHERE ${where.join(' AND ')} ORDER BY c.TABSCHEMA, c.TABNAME, c.COLNO`, params)
    return rows.map((r) => {
      const dataType = formatColumnType(r)
      const generated = r.generated === 'A' && !!r.expression
      const defaultValue = r.identity === 'Y' ? null : (r.default as string)?.trim() || null
      return {
        schemaName: r.schema as string,
        tableName: r.table as string,
        columnName: r.column as string,
        ordinalPosition: Number(r.position) + 1,
        dataType,
        nullable: r.nulls === 'Y',
        defaultValue,
        hasDefault: !_.isNil(defaultValue) || r.identity === 'Y',
        generated: generated || (r.identity === 'Y' && r.generated === 'A'),
        generationExpression: generated ? (r.expression as string) : undefined,
        comment: (r.comment as string) || null,
        extra: r.identity === 'Y' ? (r.generated === 'A' ? 'GENERATED ALWAYS AS IDENTITY' : 'GENERATED BY DEFAULT AS IDENTITY') : undefined,
        bksField: this.parseTableColumn({ column_name: r.column, data_type: dataType }),
      }
    })
  }

  async listMaterializedViewColumns(table: string, schema?: string): Promise<TableColumn[]> {
    return await this.listTableColumns(table, schema)
  }

  async getPrimaryKeys(table: string, schema?: string): Promise<PrimaryKeyColumn[]> {
    const rows = await this.select(primaryKeysSql, [schema || this.currentSchema, table])
    return rows.map((r) => ({ columnName: r.column as string, position: Number(r.position) }))
  }

  async getPrimaryKey(table: string, schema?: string): Promise<string | null> {
    const keys = await this.getPrimaryKeys(table, schema)
    return keys.length === 1 ? keys[0].columnName : null
  }

  async listTableIndexes(table: string, schema?: string): Promise<TableIndex[]> {
    const rows = await this.select(indexesSql, [schema || this.currentSchema, table])
    const grouped = _.groupBy(rows, (r) => `${r.index_schema}.${r.name}`)
    return Object.values(grouped).map((group, idx) => {
      const first = group[0]
      return {
        id: String(idx),
        name: first.name as string,
        table: first.table as string,
        schema: first.schema as string,
        unique: first.unique_rule !== 'D',
        primary: first.unique_rule === 'P',
        columns: group
          // Included columns are carried, not indexed.
          .filter((c) => c.column_order !== 'I')
          // COLORDER R (random) has no SQL keyword; it is listed as ASC.
          .map((c) => ({ name: c.column as string, order: c.column_order === 'D' ? 'DESC' : 'ASC' })),
      }
    })
  }

  async listTableTriggers(table: string, schema?: string): Promise<TableTrigger[]> {
    const rows = await this.select(triggersSql, [schema || this.currentSchema, table])
    return rows.map((r) => ({
      name: r.name as string,
      timing: r.timing as string,
      manipulation: r.event as string,
      action: r.text as string,
      condition: null,
      table: r.table as string,
      schema: r.schema as string,
    }))
  }

  async getOutgoingKeys(table: string, schema?: string) {
    const rows = await this.select(
      `${foreignKeyColumnsSql} WHERE r.TABSCHEMA = ? AND r.TABNAME = ? ORDER BY r.CONSTNAME, fk.COLSEQ`,
      [schema || this.currentSchema, table],
    )
    return this.parseForeignKeys(rows)
  }

  async getIncomingKeys(table: string, schema?: string) {
    const rows = await this.select(
      `${foreignKeyColumnsSql} WHERE r.REFTABSCHEMA = ? AND r.REFTABNAME = ? ORDER BY r.TABSCHEMA, r.TABNAME, r.CONSTNAME, fk.COLSEQ`,
      [schema || this.currentSchema, table],
    )
    return this.parseForeignKeys(rows)
  }

  async getTableReferences(table: string, schema?: string): Promise<string[]> {
    const rows = await this.select(
      `SELECT DISTINCT REFTABNAME AS "name" FROM SYSCAT.REFERENCES WHERE TABSCHEMA = ? AND TABNAME = ?`,
      [schema || this.currentSchema, table],
    )
    return rows.map((r) => r.name as string)
  }

  async listRoutines(filter?: FilterOptions): Promise<Routine[]> {
    const where: string[] = []
    const params: unknown[] = []
    if (filter?.schema) {
      where.push('ROUTINESCHEMA = ?')
      params.push(filter.schema)
    } else {
      where.push(`ROUTINESCHEMA NOT IN (${systemSchemas.map(() => '?').join(', ')})`)
      params.push(...systemSchemas)
    }
    const condition = where.length ? ` AND ${where.join(' AND ')}` : ''
    const routines = await this.select(`${routinesSql}${condition} ORDER BY ROUTINESCHEMA, ROUTINENAME`, params)
    const parameters = await this.select(
      `${routineParamsSql} WHERE ${where.join(' AND ')} ORDER BY ROUTINESCHEMA, SPECIFICNAME, ORDINAL`,
      params,
    )
    const bySpecific = _.groupBy(parameters, (p) => `${p.schema}.${p.specific_name}`)
    return routines.map((r) => {
      const params = bySpecific[`${r.schema}.${r.specific_name}`] || []
      const returns = params.find((p) => p.row_type === 'C')
      return {
        id: `${r.schema}.${r.specific_name}`,
        schema: r.schema as string,
        name: r.name as string,
        type: r.type === 'F' ? 'function' : 'procedure',
        returnType: returns ? String(returns.type).trim() : undefined,
        entityType: 'routine',
        routineParams: params
          .filter((p) => ['P', 'O', 'B'].includes(p.row_type as string))
          .map((p) => ({
            name: p.name as string,
            type: String(p.type).trim(),
            length: Number(p.length) || undefined,
          })),
      }
    })
  }

  async getTableProperties(table: string, schema?: string): Promise<TableProperties | null> {
    schema = schema || this.currentSchema
    const [info] = await this.select(
      `SELECT REMARKS AS "description", TRIM(OWNER) AS "owner", VARCHAR(CREATE_TIME) AS "created", TYPE AS "type"
       FROM SYSCAT.TABLES WHERE TABSCHEMA = ? AND TABNAME = ?`,
      [schema, table],
    )
    const isTable = info?.type === 'T' || info?.type === 'S'
    const [indexes, relations, triggers, sizes] = await Promise.all([
      isTable ? this.listTableIndexes(table, schema) : Promise.resolve([]),
      isTable ? this.getTableKeys(table, schema) : Promise.resolve([]),
      isTable ? this.listTableTriggers(table, schema) : Promise.resolve([]),
      isTable ? this.tableSizes(table, schema) : Promise.resolve(undefined),
    ])
    return {
      description: (info?.description as string) || undefined,
      owner: info?.owner as string,
      createdAt: info?.created as string,
      size: sizes?.size,
      indexSize: sizes?.indexSize,
      indexes,
      relations,
      triggers,
    }
  }

  /** Physical sizes in bytes; needs access to SYSPROC.ADMIN_GET_TAB_INFO. */
  private async tableSizes(table: string, schema: string): Promise<{ size: number, indexSize: number } | undefined> {
    try {
      const [row] = await this.select(
        `SELECT SUM(DATA_OBJECT_P_SIZE + LONG_OBJECT_P_SIZE + LOB_OBJECT_P_SIZE + XML_OBJECT_P_SIZE) AS "size",
                SUM(INDEX_OBJECT_P_SIZE) AS "index_size"
         FROM TABLE(SYSPROC.ADMIN_GET_TAB_INFO(?, ?)) AS t`,
        [schema, table],
      )
      // The function reports kilobytes.
      return { size: Number(row?.size ?? 0) * 1024, indexSize: Number(row?.index_size ?? 0) * 1024 }
    } catch (err) {
      log.debug('table size unavailable', err.message)
      return undefined
    }
  }

  async getQuerySelectTop(table: string, limit: number, schema?: string): Promise<string> {
    return `SELECT * FROM ${this.tableName(table, schema)} FETCH FIRST ${limit} ROWS ONLY`
  }

  // Create structure ************************************************************

  async listCharsets(): Promise<string[]> {
    return []
  }

  async getDefaultCharset(): Promise<string> {
    return null
  }

  async listCollations(_charset: string): Promise<string[]> {
    return []
  }

  async createDatabase(_databaseName: string, _charset: string, _collation: string): Promise<string> {
    throw new Error('Db2 databases are created with the db2 command line (CREATE DATABASE), not SQL')
  }

  async createDatabaseSQL(): Promise<string> {
    return '-- Run this with the db2 command line processor as the instance owner:\nCREATE DATABASE newdb USING CODESET UTF-8 TERRITORY US'
  }

  async getTableCreateScript(table: string, schema?: string): Promise<string> {
    schema = schema || this.currentSchema
    const columns = await this.listTableColumns(table, schema)
    if (!columns.length) return ''
    const keys = await this.getPrimaryKeys(table, schema)
    const outgoing = await this.getOutgoingKeys(table, schema)
    const lines = columns.map((c) => {
      const parts = [this.wrapIdentifier(c.columnName), c.dataType]
      // SYSCAT.COLUMNS.TEXT holds only "AS (expr)".
      if (c.generationExpression) parts.push(`GENERATED ALWAYS ${c.generationExpression.replace(/^\s*GENERATED\s+ALWAYS\s+/i, '')}`)
      if (c.extra) parts.push(c.extra)
      if (!c.nullable) parts.push('NOT NULL')
      if (c.defaultValue) parts.push(`DEFAULT ${c.defaultValue}`)
      return `  ${parts.join(' ')}`
    })
    if (keys.length) {
      lines.push(`  PRIMARY KEY (${_.sortBy(keys, 'position').map((k) => this.wrapIdentifier(k.columnName)).join(', ')})`)
    }
    for (const key of outgoing) {
      const from = _.castArray(key.fromColumn).map((c) => this.wrapIdentifier(c)).join(', ')
      const to = _.castArray(key.toColumn).map((c) => this.wrapIdentifier(c)).join(', ')
      const onDelete = key.onDelete && key.onDelete !== 'NO ACTION' ? ` ON DELETE ${key.onDelete}` : ''
      lines.push(
        `  CONSTRAINT ${this.wrapIdentifier(key.constraintName)} FOREIGN KEY (${from}) REFERENCES ${this.tableName(key.toTable, key.toSchema)} (${to})${onDelete}`,
      )
    }
    const indexes = (await this.listTableIndexes(table, schema)).filter((i) => !i.primary)
    const indexSql = indexes.map((i) => {
      const cols = i.columns.map((c) => `${this.wrapIdentifier(c.name)} ${c.order}`).join(', ')
      return `CREATE ${i.unique ? 'UNIQUE ' : ''}INDEX ${this.wrapIdentifier(i.name)} ON ${this.tableName(table, schema)} (${cols});`
    })
    return [`CREATE TABLE ${this.tableName(table, schema)} (\n${lines.join(',\n')}\n);`, ...indexSql].join('\n')
  }

  async getViewCreateScript(view: string, schema?: string): Promise<string[]> {
    const rows = await this.select(
      `SELECT TEXT AS "text" FROM SYSCAT.VIEWS WHERE VIEWSCHEMA = ? AND VIEWNAME = ?`,
      [schema || this.currentSchema, view],
    )
    return rows.map((r) => r.text as string)
  }

  async getMaterializedViewCreateScript(view: string, schema?: string): Promise<string[]> {
    return await this.getViewCreateScript(view, schema)
  }

  async getRoutineCreateScript(routine: string, _type: string, schema?: string, id?: string): Promise<string[]> {
    schema = schema || this.currentSchema
    // `id` is schema.specificname, which tells overloaded routines apart.
    const specific = id?.startsWith(`${schema}.`) ? id.slice(schema.length + 1) : undefined
    const rows = specific
      ? await this.select(`SELECT TEXT AS "text" FROM SYSCAT.ROUTINES WHERE ROUTINESCHEMA = ? AND SPECIFICNAME = ?`, [schema, specific])
      : await this.select(`SELECT TEXT AS "text" FROM SYSCAT.ROUTINES WHERE ROUTINESCHEMA = ? AND ROUTINENAME = ?`, [schema, routine])
    return rows.map((r) => r.text as string).filter((t) => !!t)
  }

  // Make changes ****************************************************************

  async alterTable(change: AlterTableSpec): Promise<void> {
    const sql = await this.alterTableSql(change)
    if (!sql) return
    await this.driverExecuteMultiple(sql)
  }

  async executeApplyChanges(changes: TableChanges, tabId?: number): Promise<TableUpdateResult[]> {
    const run = async (connection: Connection) => {
      const statements = [
        ...buildInsertQueries(this.knex, changes.inserts || []),
        ...buildUpdateQueries(this.knex, changes.updates || []),
        ...buildDeleteQueries(this.knex, changes.deletes || []),
      ]
      for (const sql of statements) {
        await this.driverExecuteSingle(sql, { connection })
      }
      const results: TableUpdateResult[] = []
      for (const sql of buildSelectQueriesFromUpdates(this.knex, changes.updates || [])) {
        const result = await this.driverExecuteSingle(sql, { connection })
        results.push(this.toObjects(result)[0])
      }
      return results
    }
    if (tabId && this.reservedConnections.has(tabId)) {
      return await run(this.peekConnection(tabId))
    }
    return await this.runWithTransaction(run)
  }

  async setTableDescription(table: string, description: string, schema?: string): Promise<string> {
    await this.driverExecuteSingle(`COMMENT ON TABLE ${this.tableName(table, schema)} IS ${D.escapeString(description || '', true) ?? "''"}`)
    return description
  }

  async setElementNameSql(elementName: string, newElementName: string, typeOfElement: DatabaseElement, schema?: string): Promise<string> {
    if (typeOfElement !== DatabaseElement.TABLE) return ''
    return `RENAME TABLE ${this.tableName(elementName, schema)} TO ${this.wrapIdentifier(newElementName)}`
  }

  async dropElement(elementName: string, typeOfElement: DatabaseElement, schema?: string): Promise<void> {
    let sql: string
    switch (typeOfElement) {
      case DatabaseElement.SCHEMA:
        sql = `DROP SCHEMA ${this.wrapIdentifier(elementName)} RESTRICT`
        break
      case DatabaseElement.TABLE:
      case DatabaseElement['MATERIALIZED-VIEW']:
        sql = `DROP TABLE ${this.tableName(elementName, schema)}`
        break
      case DatabaseElement.VIEW:
        sql = `DROP VIEW ${this.tableName(elementName, schema)}`
        break
      default:
        throw new Error(`Cannot drop a ${typeOfElement} from Db2`)
    }
    await this.driverExecuteSingle(sql)
  }

  async truncateElementSql(elementName: string, typeOfElement: DatabaseElement, schema?: string): Promise<string> {
    if (typeOfElement !== DatabaseElement.TABLE) return ''
    return `TRUNCATE TABLE ${this.tableName(elementName, schema)} IMMEDIATE`
  }

  async truncateAllTables(schema?: string): Promise<void> {
    const tables = await this.listTables({ schema: schema || this.currentSchema })
    await this.runWithConnection(async (connection) => {
      for (const table of tables) {
        await this.driverExecuteSingle(`TRUNCATE TABLE ${this.tableName(table.name, table.schema)} IMMEDIATE`, { connection })
      }
    })
  }

  async duplicateTable(tableName: string, duplicateTableName: string, schema?: string): Promise<void> {
    await this.driverExecuteSingle(await this.duplicateTableSql(tableName, duplicateTableName, schema))
  }

  async duplicateTableSql(tableName: string, duplicateTableName: string, schema?: string): Promise<string> {
    return `CREATE TABLE ${this.tableName(duplicateTableName, schema)} AS (SELECT * FROM ${this.tableName(tableName, schema)}) WITH DATA`
  }

  // Table view ****************************************************************

  async getTableLength(table: string, schema?: string): Promise<number> {
    const [row] = await this.select(`SELECT COUNT_BIG(*) AS "total" FROM ${this.tableName(table, schema)}`)
    return Number(row?.total ?? 0)
  }

  async selectTop(table: string, offset: number, limit: number, orderBy: OrderBy[], filters: string | TableFilter[], schema?: string, selects?: string[]): Promise<TableResult> {
    const columns = await this.listTableColumns(table, schema)
    const { query, params } = this.buildSelect(table, offset, limit, orderBy, filters, schema, selects, columns)
    const result = await this.driverExecuteSingle(query, { params })
    const fields = this.parseQueryResultColumns(result, columns)
    const rows = this.toObjects(result)
    await this.serializeQueryResult({ ...result, rows: rows as any, arrayMode: false } as any, fields)
    return { result: rows, fields }
  }

  async selectTopSql(table: string, offset: number, limit: number, orderBy: OrderBy[], filters: string | TableFilter[], schema?: string, selects?: string[]): Promise<string> {
    const columns = await this.listTableColumns(table, schema)
    const { query, params } = this.buildSelect(table, offset, limit, orderBy, filters, schema, selects, columns)
    return this.knex.raw(query, params as any[]).toQuery()
  }

  async selectTopStream(table: string, orderBy: OrderBy[], filters: string | TableFilter[], chunkSize: number, schema?: string): Promise<StreamResults> {
    const columns = await this.listTableColumns(table, schema)
    const { query, params, countQuery } = this.buildSelect(table, null, null, orderBy, filters, schema, ['*'], columns)
    const [count] = this.toObjects(await this.driverExecuteSingle(countQuery, { params }))
    return {
      totalRows: Number(Object.values(count ?? {})[0] ?? 0),
      columns,
      cursor: new Db2Cursor(this.pool, query, params, chunkSize),
    }
  }

  async queryStream(query: string, chunkSize: number): Promise<StreamResults> {
    const cursor = new Db2Cursor(this.pool, stripTerminator(query), [], chunkSize)
    return { totalRows: undefined, columns: undefined, cursor }
  }

  private buildSelect(
    table: string, offset: number | null, limit: number | null, orderBy: OrderBy[],
    filters: string | TableFilter[], schema: string | undefined, selects: string[] = ['*'], columns: ExtendedTableColumn[] = [],
  ) {
    let where = ''
    let params: unknown[] = []
    if (_.isString(filters)) {
      where = filters.trim() ? `WHERE ${filters}` : ''
    } else {
      const built = buildFilterString(filters, columns, (s) => this.wrapIdentifier(s))
      where = built.filterString
      params = built.filterParams
    }
    const order = orderBy?.length
      ? `ORDER BY ${orderBy.map((o) => `${this.wrapIdentifier(o.field)} ${o.dir.toUpperCase() === 'DESC' ? 'DESC' : 'ASC'}`).join(', ')}`
      : ''
    const page = [
      _.isNumber(offset) && offset > 0 ? `OFFSET ${offset} ROWS` : '',
      _.isNumber(limit) ? `FETCH FIRST ${limit} ROWS ONLY` : '',
    ].filter((s) => !!s).join(' ')
    const columnList = !selects?.length || selects.includes('*') ? '*' : selects.map((s) => this.wrapIdentifier(s)).join(', ')
    const from = `FROM ${this.tableName(table, schema)} ${where}`
    return {
      query: `SELECT ${columnList} ${from} ${order} ${page}`.trim(),
      countQuery: `SELECT COUNT_BIG(*) AS "total" ${from}`,
      params,
    }
  }

  // Queries *******************************************************************

  async query(queryText: string, tabId?: number): Promise<CancelableQuery> {
    const cancelable = createCancelablePromise(errors.CANCELED_BY_USER)
    const controller = new AbortController()
    let canceling = false
    return {
      execute: async (): Promise<NgQueryResult[]> => {
        try {
          const data = await Promise.race([
            cancelable.wait(),
            this.executeQuery(queryText, { tabId, signal: controller.signal }),
          ])
          return data || []
        } catch (err) {
          if (canceling) {
            err.sqlectronError = 'CANCELED_BY_USER'
          }
          throw err
        } finally {
          cancelable.discard()
        }
      },
      cancel: async (): Promise<void> => {
        canceling = true
        // The server interrupts the running statement; the connection stays.
        controller.abort()
        cancelable.cancel()
      },
    }
  }

  async executeQuery(queryText: string, options: ExecuteOptions & Record<string, any> = {}): Promise<NgQueryResult[]> {
    const results = await this.driverExecuteMultiple(queryText, options)
    return results.flatMap((result) => this.toNgResults(result))
  }

  private toNgResults(result: Db2Result): NgQueryResult[] {
    const sets = result.resultSets?.length
      ? result.resultSets.map((s) => ({ columns: s.columns.map((c) => ({ name: c.name, type: c.typeName })), rows: s.rows }))
      : [{ columns: result.columns, rows: result.rows }]
    return sets.map((set) => {
      const fields: FieldDescriptor[] = set.columns.map((c, idx) => ({ id: `c${idx}`, name: c.name, dataType: c.type }))
      const ids = fields.map((f) => f.id)
      const isListing = set.columns.length > 0
      return {
        command: result.statement?.type,
        text: result.statement?.text,
        fields,
        rows: set.rows.map((row) => _.zipObject(ids, row)),
        rowCount: set.rows.length,
        affectedRows: isListing ? 0 : result.rowCount,
      }
    })
  }

  protected identifyCommands(queryText: string, identifyOptions: Partial<IdentifyOptions> = {}): IdentifyResult[] {
    // The generic splitter cuts an anonymous BEGIN ... END block at each
    // inner semicolon, so a block is sent whole.
    if (COMPOUND_BLOCK.test(queryText)) {
      const text = queryText.trim()
      return [{
        start: 0,
        end: text.length,
        text,
        type: 'UNKNOWN',
        executionType: 'MODIFICATION',
        parameters: [],
        tables: [],
        columns: [],
      }]
    }
    return super.identifyCommands(queryText, identifyOptions)
  }

  protected readOnlyCheck(q: string, options: any): IdentifyResult[] {
    if (!COMPOUND_BLOCK.test(q)) return super.readOnlyCheck(q, options)
    const statements = this.identifyCommands(q)
    if (this.violatesReadOnly(statements, options)) throw new Error(errorMessages.readOnly)
    return statements
  }

  protected async rawExecuteQuery(q: string, options: ExecuteOptions = {}): Promise<Db2Result | Db2Result[]> {
    const statements = options.statements?.length ? options.statements : this.identifyCommands(q)
    const run = async (connection: Connection) => {
      const results: Db2Result[] = []
      for (const statement of statements) {
        const text = stripTerminator(statement.text)
        if (!text) continue
        results.push(await this.runStatement(connection, text, statement, options))
      }
      return results
    }
    if (options.connection) return await run(options.connection)
    if (options.tabId && this.reservedConnections.has(options.tabId)) {
      return await run(this.peekConnection(options.tabId))
    }
    return await this.runWithConnection(run)
  }

  private async runStatement(connection: Connection, text: string, statement: IdentifyResult, options: ExecuteOptions): Promise<Db2Result> {
    if (TRANSACTION_END.test(text)) {
      // COMMIT and ROLLBACK typed in the editor end the driver's unit of
      // work, so the driver keeps its own state in step.
      const word = TRANSACTION_END.exec(text)[1].toUpperCase()
      await (word === 'COMMIT' ? connection.commit() : connection.rollback())
      return { columns: [], rows: [], arrayMode: true, rowCount: 0, statement }
    }
    log.debug('executing', text)
    const res: Db2QueryResult<unknown[]> = await connection.query(text, options.params ?? [], {
      rowMode: 'array',
      signal: options.signal,
    })
    return {
      columns: res.columns.map((c) => ({ name: c.name, type: c.typeName })),
      rows: res.rows,
      arrayMode: true,
      rowCount: res.rowCount,
      statement,
      resultSets: res.resultSets?.map((s) => ({ columns: s.columns, rows: s.rows as unknown[][] })),
    }
  }

  /** Run catalog SQL and return rows as objects keyed by column name. */
  private async select(sql: string, params: unknown[] = []): Promise<Record<string, unknown>[]> {
    const result = await this.driverExecuteSingle(sql, { params })
    return this.toObjects(result)
  }

  private toObjects(result: Db2Result): Record<string, unknown>[] {
    if (!result) return []
    const names = result.columns.map((c) => c.name)
    return result.rows.map((row) => _.zipObject(names, row))
  }

  protected parseQueryResultColumns(qr: Db2Result, columns: ExtendedTableColumn[] = []): BksField[] {
    return qr.columns.map((c) => {
      const column = columns.find((col) => col.columnName === c.name)
      return column?.bksField ?? { name: c.name, bksType: isBinary(c.type) ? 'BINARY' : 'UNKNOWN' }
    })
  }

  protected parseTableColumn(column: { column_name: unknown, data_type: unknown }): BksField {
    return { name: column.column_name as string, bksType: isBinary(column.data_type as string) ? 'BINARY' : 'UNKNOWN' }
  }

  // Connections and transactions **********************************************

  async runWithConnection<T>(child: (c: Connection) => Promise<T>): Promise<T> {
    if (!this.pool) throw new Error('Not connected to Db2')
    return await this.pool.use(child)
  }

  private async runWithTransaction<T>(child: (c: Connection) => Promise<T>): Promise<T> {
    return await this.runWithConnection(async (connection) => {
      await connection.setAutocommit(false)
      try {
        const result = await child(connection)
        await connection.commit()
        return result
      } catch (err) {
        await connection.rollback().catch((e) => log.warn('rollback failed', e))
        throw err
      } finally {
        if (!connection.closed) await connection.setAutocommit(true).catch(() => undefined)
      }
    })
  }

  async reserveConnection(tabId: number): Promise<void> {
    this.throwIfHasConnection(tabId)
    const max = BksConfig.db.db2?.maxReservedConnections ?? BksConfig.db.default.maxReservedConnections
    if (this.reservedConnections.size >= max) {
      throw new Error(errorMessages.maxReservedConnections)
    }
    this.pushConnection(tabId, await this.pool.acquire())
  }

  async releaseConnection(tabId: number): Promise<void> {
    const conn = this.popConnection(tabId)
    // The pool rolls back anything left open and restores autocommit.
    if (conn) this.pool.release(conn)
  }

  async startTransaction(tabId: number): Promise<void> {
    await this.peekConnection(tabId).setAutocommit(false)
  }

  async commitTransaction(tabId: number): Promise<void> {
    const conn = this.peekConnection(tabId)
    try {
      await conn.commit()
    } finally {
      await conn.setAutocommit(true)
    }
  }

  async rollbackTransaction(tabId: number): Promise<void> {
    const conn = this.peekConnection(tabId)
    try {
      await conn.rollback()
    } finally {
      await conn.setAutocommit(true)
    }
  }

  // Import ********************************************************************

  async importBeginCommand(_table: TableOrView, { executeOptions }: ImportFuncOptions): Promise<any> {
    await (executeOptions.connection as Connection).setAutocommit(false)
  }

  async importTruncateCommand(table: TableOrView, { executeOptions }: ImportFuncOptions): Promise<any> {
    // TRUNCATE must start a unit of work.
    const connection = executeOptions.connection as Connection
    await connection.commit()
    return await this.rawExecuteQuery(`TRUNCATE TABLE ${this.tableName(table.name, table.schema)} IMMEDIATE`, { connection })
  }

  async importLineReadCommand(_table: TableOrView, sqlString: string | string[], { executeOptions }: ImportFuncOptions): Promise<any> {
    const sql = _.isArray(sqlString) ? sqlString.join(';') : sqlString
    return await this.rawExecuteQuery(sql, { connection: executeOptions.connection })
  }

  async importCommitCommand(_table: TableOrView, { executeOptions }: ImportFuncOptions): Promise<any> {
    await (executeOptions.connection as Connection).commit()
  }

  async importRollbackCommand(_table: TableOrView, { executeOptions }: ImportFuncOptions): Promise<any> {
    const connection = executeOptions.connection as Connection
    if (!connection.closed) await connection.rollback()
  }

  async importFinalCommand(_table: TableOrView, { executeOptions }: ImportFuncOptions): Promise<any> {
    const connection = executeOptions.connection as Connection
    if (!connection.closed) await connection.setAutocommit(true)
  }

  /** Insert-or-update for imports: a MERGE keyed on the primary key. */
  private upsertSql(table: DatabaseEntity, data: Record<string, unknown>[], primaryKeys: string[]): string {
    const columns = Object.keys(data[0])
    const others = columns.filter((c) => !primaryKeys.includes(c))
    const escape = (value: unknown) => this.knex.raw('?', [value as any]).toQuery()
    const rows = data.map((row) => `(${columns.map((c) => escape(row[c])).join(', ')})`).join(', ')
    const col = (c: string) => this.wrapIdentifier(c)
    const sql = [
      `MERGE INTO ${this.tableName(table.name, table.schema)} AS target`,
      `USING (VALUES ${rows}) AS source (${columns.map(col).join(', ')})`,
      `ON ${primaryKeys.map((k) => `target.${col(k)} = source.${col(k)}`).join(' AND ')}`,
    ]
    if (others.length) {
      sql.push(`WHEN MATCHED THEN UPDATE SET ${others.map((c) => `target.${col(c)} = source.${col(c)}`).join(', ')}`)
    }
    sql.push(`WHEN NOT MATCHED THEN INSERT (${columns.map(col).join(', ')}) VALUES (${columns.map((c) => `source.${col(c)}`).join(', ')})`)
    return sql.join('\n')
  }

  // Helpers *******************************************************************

  wrapIdentifier(value: string): string {
    return D.wrapIdentifier(value)
  }

  private tableName(table: string, schema?: string): string {
    return `${this.wrapIdentifier(schema || this.currentSchema)}.${this.wrapIdentifier(table)}`
  }
}

/** Db2 rejects a statement terminator on most statements. */
function stripTerminator(sql: string): string {
  return sql.trim().replace(/;+\s*$/, '').trim()
}

function isBinary(type?: string): boolean {
  const upper = (type || '').toUpperCase()
  return binaryTypes.some((t) => upper.startsWith(t)) || upper.endsWith('FOR BIT DATA')
}

const lengthTypes = ['CHARACTER', 'CHAR', 'VARCHAR', 'GRAPHIC', 'VARGRAPHIC', 'BINARY', 'VARBINARY']
const lobTypes = ['CLOB', 'BLOB', 'DBCLOB']

/** The column's type as it would be written in DDL. */
function formatColumnType(row: Record<string, unknown>): string {
  const type = String(row.type).trim().toUpperCase()
  const length = Number(row.length)
  const scale = Number(row.scale)
  // CODEPAGE 0 on a character column means FOR BIT DATA.
  const forBitData = row.codepage === 0 && ['CHARACTER', 'VARCHAR'].includes(type) ? ' FOR BIT DATA' : ''
  const name = type === 'CHARACTER' ? 'CHAR' : type
  if (lengthTypes.includes(type)) return `${name}(${length})${forBitData}`
  if (lobTypes.includes(type)) return `${name}(${formatLobLength(length)})`
  if (type === 'DECIMAL') return `DECIMAL(${length},${scale})`
  if (type === 'DECFLOAT') return `DECFLOAT(${length === 8 ? 16 : 34})`
  if (type === 'TIMESTAMP') return scale === 6 ? 'TIMESTAMP' : `TIMESTAMP(${scale})`
  return name
}

/** LOB lengths in the K / M / G units DDL uses. */
function formatLobLength(length: number): string {
  const units: [number, string][] = [[1024 ** 3, 'G'], [1024 ** 2, 'M'], [1024, 'K']]
  const unit = units.find(([size]) => length >= size && length % size === 0)
  return unit ? `${length / unit[0]}${unit[1]}` : String(length)
}

