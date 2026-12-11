// Copyright (c) 2015 The SQLECTRON Team
import _ from 'lodash'
import logRaw from '@bksLogger'
import { TableChanges, TableDelete, TableFilter, TableInsert, TableUpdate, BuildInsertOptions, OrderBy } from '../models'
import { ForeignKeyRow, TableKey } from '@shared/lib/dialects/models'
import { isListFilter, joinFilters } from '@/common/utils'
import { IdentifyResult } from 'sql-query-identifier/lib/defines'
import { fromIni } from "@aws-sdk/credential-providers";
import { Signer } from "@aws-sdk/rds-signer";
import {
  AWSCredentials
} from "@/lib/db/authentication/amazon-redshift";
import { IamAuthOptions, IamAuthType, IDbConnectionServerConfig } from "@/lib/db/types";
import { AuthOptions } from "@/lib/db/authentication/azure";
import { spawn } from "child_process";
import { loadSharedConfigFiles } from "@smithy/shared-ini-file-loader";
import { AwsCredentialIdentity, RuntimeConfigAwsCredentialIdentityProvider } from '@aws-sdk/types'
import platformInfo from '@/common/platform_info'

const log = logRaw.scope('db/util')

export class ClientError extends Error {
  helpLink = null
  constructor(message: string, helpLink: string) {
    super(message)
    this.helpLink = helpLink
  }
}

export function escapeString(value) {
  if (_.isNil(value)) return null
  return value.toString().replaceAll("'", "''")
}

export function escapeLiteral(value) {
  if (_.isNil(value)) return null
  return value.toString().replaceAll(';', '')
}

export function joinQueries(queries) {
  const results = queries.map((sql) => {
    return sql.match(/;\s*$/g) ? sql : `${sql};`
  })
  return results.join("")
}

export function buildSchemaFilter(filter, schemaField, wrapIdentifier: (s: string) => string = ansiWrapIdentifier) {
  if (!filter) return null
  const { schema, only, ignore } = filter
  const field = wrapIdentifierPath(schemaField, wrapIdentifier);

  if (schema) {
    return `${field} = '${escapeString(schema)}'`;
  }

  const where = [];

  if (only && only.length) {
    where.push(`${field} IN (${only.map((name) => `'${escapeString(name)}'`).join(',')})`);
  }

  if (ignore && ignore.length) {
    where.push(`${field} NOT IN (${ignore.map((name) => `'${escapeString(name)}'`).join(',')})`);
  }

  return where.join(' AND ');
}

export function buildDatabaseFilter(filter, databaseField, wrapIdentifier: (s: string) => string = ansiWrapIdentifier) {
  if (!filter) {
    return null
  }
  const { only, ignore, database } = filter
  const field = wrapIdentifierPath(databaseField, wrapIdentifier);

  if (database) {
    return `${field} = '${escapeString(database)}'`;
  }

  const where = [];

  if (only && only.length) {
    where.push(`${field} IN (${only.map((name) => `'${escapeString(name)}'`).join(',')})`);
  }

  if (ignore && ignore.length) {
    where.push(`${field} NOT IN (${ignore.map((name) => `'${escapeString(name)}'`).join(',')})`);
  }

  return where.join(' AND ');
}

// Wraps a dotted identifier path (e.g. "r.routine_schema") by applying
// `wrap` to each segment. Single-segment paths pass through one wrap call.
function wrapIdentifierPath(path: string, wrap: (s: string) => string): string {
  return path.split('.').map(wrap).join('.');
}

// ANSI SQL identifier quoting. Safe default: every dialect that currently
// calls the filter helpers (PG, SQL Server, Trino, DuckDB, SQL Anywhere)
// accepts double-quoted identifiers.
function ansiWrapIdentifier(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

function defaultWrapIdentifier(value) {
  return (value !== '*' ? `\`${value.replace(/`/g, '``')}\`` : '*');
}

export function getEntraOptions(server, extra): AuthOptions {
  return {
    password: server.config?.password,
    userName: server.config?.user,
    tenantId: server.config?.azureAuthOptions.tenantId,
    clientId: server.config?.azureAuthOptions.clientId,
    clientSecret: server.config?.azureAuthOptions.clientSecret,
    msiEndpoint: server.config?.azureAuthOptions.msiEndpoint,
    cliPath: server.config?.azureAuthOptions.cliPath,
    ...extra
  };
}

export function buildFilterString(filters: TableFilter[], columns = [], wrapIdentifier: (s: string) => string) {
  let filterString = ""
  let filterParams = []
  if (filters && _.isArray(filters) && filters.length > 0) {
    const allFilters = filters.map((item) => {
      const column = columns.find((c) => c.columnName === item.field)
      const field = column?.dataType.toUpperCase().includes('BINARY') ?
        `HEX(${wrapIdentifier(item.field)})` :
        wrapIdentifier(item.field);

      if (isListFilter(item.type)) {
        const questionMarks = _.isArray(item.value) ?
          item.value.map(() => '?').join(',')
          : '?'

        return `${field} ${item.type.toUpperCase()} (${questionMarks})`
      } else if (item.type.includes('is')) {
        return `${field} ${item.type.toUpperCase()} NULL`
      }
      return `${field} ${item.type.toUpperCase()} ?`
    })
    filterString = "WHERE " + joinFilters(allFilters, filters)

    log.info('FILTER: ', filterString)

    filterParams = filters.filter((item) => !!item.value).flatMap((item) => {
      return _.isArray(item.value) ? item.value : [item.value]
    })
  }
  return {
    filterString, filterParams
  }
}

export function applyChangesSql(changes: TableChanges, knex: any): string {
  const queries = [
    ...buildInsertQueries(knex, changes.inserts || []),
    ...buildUpdateQueries(knex, changes.updates || []),
    ...buildDeleteQueries(knex, changes.deletes || [])
  ].filter((i) => !!i && _.isString(i)).join(';')

  if (queries.length)
    return queries.endsWith(';') ? queries : `${queries};`
}

export function buildSelectTopQuery(
  table: string,
  offset: number,
  limit: number,
  orderBy: OrderBy[],
  filters: string | TableFilter[],
  countTitle = 'total',
  columns = [],
  selects = ['*'],
  schema?: string,
  wrapIdentifier: (s: string) => string = defaultWrapIdentifier
) {
  log.debug('building selectTop for', table, offset, limit, orderBy, selects)
  let orderByString = ""

  if (orderBy && orderBy.length > 0) {
    orderByString = "ORDER BY " + (orderBy.map((item: any) => {
      if (_.isObject(item)) {
        return `${wrapIdentifier(item['field'])} ${item['dir'].toUpperCase()}`
      } else {
        return wrapIdentifier(item)
      }
    })).join(",")
  }
  let filterString = ""
  let filterParams = []
  if (_.isString(filters)) {
    filterString = `WHERE ${filters}`
  } else {
    const filterBlob = buildFilterString(filters, columns, wrapIdentifier)
    filterString = filterBlob.filterString
    filterParams = filterBlob.filterParams
  }

  const selectSQL = `SELECT ${selects.map((s) => wrapIdentifier(s)).join(", ")}`
  const baseSQL = `
    FROM ${schema ? `${wrapIdentifier(schema)}.` : ''}${wrapIdentifier(table)}
    ${filterString}
  `
  const countSQL = `
    select count(*) as ${countTitle} ${baseSQL}
  `
  const sql = `
    ${selectSQL} ${baseSQL}
    ${orderByString}
    ${_.isNumber(limit) ? `LIMIT ${limit}` : ''}
    ${_.isNumber(offset) ? `OFFSET ${offset}` : ""}
    `
  return {query: sql, countQuery: countSQL, params: filterParams}
}

export async function executeSelectTop(queries, conn, executor) {
  const { query, params } = queries
  const result = await executor(conn, { query, params })
  return {
    result: result.data,
    fields: Object.keys(result.data[0] || {})
  }
}

export async function genericSelectTop(conn, table, offset, limit, orderBy, filters, executor, selects){
  const queries = buildSelectTopQuery(table, offset, limit, orderBy, filters, undefined, undefined, selects)
  return await executeSelectTop(queries, conn, executor)
}

export function buildInsertQuery(knex, insert: TableInsert, { columns = [], bitConversionFunc = _.toNumber, runAsUpsert = false, primaryKeys = [] as string[], createUpsertFunc = null }: BuildInsertOptions = {}) {
  const data = _.cloneDeep(insert.data)
  const canRunAsUpsert = _.intersection(Object.keys(data[0]), primaryKeys).length === primaryKeys.length && runAsUpsert
  data.forEach((item) => {
    const insertColumns = Object.keys(item)
    insertColumns.forEach((ic) => {
      const matching = _.find(columns, (c) => c.columnName === ic)
      if (matching && matching.dataType && matching.dataType.startsWith('bit(') && !_.isNil(item[ic])) {
        if (matching.dataType === 'bit(1)') {
          item[ic] = bitConversionFunc(item[ic])
        } else {
          item[ic] = parseBitLiteral(item[ic], `${insert.table}.${ic}`)
        }
      } else if (matching && matching.dataType && matching.dataType.startsWith('bit') && _.isBoolean(item[ic])) {
        item[ic] = item[ic] ? 1 : 0;
      }
      // HACK (@day): fixes #1734. Knex reads any '?' in identifiers as a parameter, so we need to escape any that appear.
      if (ic.includes('?')) {
        const newIc = ic.replaceAll('?', '\\?');
        item[newIc] = item[ic];
        delete item[ic];
      }
    })

  })

  const table = insert.dataset ? `${insert.dataset}.${insert.table}` : insert.table;
  const builder = knex(table);

  if (insert.schema) {
    builder.withSchema(insert.schema)
  }

  if (canRunAsUpsert && typeof(createUpsertFunc) === 'function'){
    return createUpsertFunc({ schema: insert.schema, name: insert.table, entityType: 'table' }, data, primaryKeys)
  } else if (canRunAsUpsert) {
    // https://knexjs.org/guide/query-builder.html#onconflict
    return builder
      .insert(data)
      .onConflict(primaryKeys)
      .merge()
      .toQuery()
  }

  return builder
    .insert(data)
    .toQuery()
}

// parseBitLiteral converts a bit literal from the editor ("b'0101'") into the value
// a driver expects. A value wider than 53 bits keeps its exact decimal form,
// because it does not fit in a double.
export function parseBitLiteral(value: unknown, target?: string): number | string {
  const where = target ? ` for ${target}` : ''
  const binary = typeof value === 'string' ? /^b'([01]+)'$/i.exec(value.trim())?.[1] : undefined
  if (!binary) {
    throw new ClientError(`Invalid bit value${where}: ${String(value)}`, null)
  }
  return binary.length > 53 ? BigInt(`0b${binary}`).toString() : parseInt(binary, 2)
}

export function buildInsertQueries(knex, inserts, { runAsUpsert = false, primaryKeys = [], createUpsertFunc = null } = {}) {
  if (!inserts) return []
  return inserts.map(insert => buildInsertQuery(knex, insert, { runAsUpsert, primaryKeys, createUpsertFunc }))
}

export interface UpdateRowGroup {
  table: string
  schema?: string
  dataset?: string
  // primary key values that identify the row
  where: Record<string, unknown>
  // one entry per column changed on that row, the last write to a column wins
  columns: ColumnUpdate[]
  // every update of the row, in the order the caller passed them in
  updates: TableUpdate[]
}

export interface ColumnUpdate {
  column: string
  value: unknown
  // the update the value and its type information came from
  update: TableUpdate
}

// keyValue renders a primary key value as a type-prefixed string: rows that share a
// key get the same grouping key, and distinct values never collapse into it.
function keyValue(value: unknown): string {
  if (value === undefined) return 'undefined'
  if (value === null) return 'null'
  if (Buffer.isBuffer(value)) return `buffer:${value.toString('base64')}`
  if (value instanceof Date) return `date:${value.toISOString()}`
  if (typeof value === 'bigint') return `bigint:${value.toString()}`
  if (typeof value === 'number') return `number:${String(value)}`
  if (typeof value === 'string') return `string:${value}`
  if (typeof value === 'boolean') return `boolean:${String(value)}`
  if (typeof value === 'object') {
    // A driver may wrap binary data in its own type, e.g. DuckDBBlobValue holds
    // the bytes in `bytes` and adds a toSQL method.
    const bytes = (value as { bytes?: unknown }).bytes
    if (bytes instanceof Uint8Array) return `bytes:${Buffer.from(bytes).toString('base64')}`
    // A primary key of an object type (a JSON column, a decimal) compares by
    // content. Keys are sorted so the same value always renders the same way.
    return `object:${stableValue(value)}`
  }
  return `${typeof value}:${String(value)}`
}

// stableValue serializes a value with its object keys sorted. A value it cannot
// render is rejected: grouping it with another row would update the wrong row.
function stableValue(value: unknown, seen = new Set<unknown>()): string {
  if (Array.isArray(value)) {
    if (seen.has(value)) {
      throw unserializableKey(typeof value)
    }
    seen.add(value)
    const rendered = `array:${value.map((item) => stableValue(item, seen)).join(',')}`
    seen.delete(value)
    return rendered
  }
  if (value === null) {
    return 'null'
  }
  if (typeof value === 'object') {
    if (seen.has(value)) {
      throw unserializableKey(typeof value)
    }
    seen.add(value)
    // Keys are sorted so the same value always renders the same way.
    const entries = Object.keys(value as Record<string, unknown>)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableValue((value as Record<string, unknown>)[key], seen)}`)
    seen.delete(value)
    return `object:{${entries.join(',')}}`
  }
  if (typeof value === 'bigint') {
    return `bigint:${value.toString()}`
  }
  if (typeof value === 'function' || typeof value === 'symbol') {
    throw unserializableKey(typeof value)
  }
  return `${typeof value}:${String(value)}`
}

function unserializableKey(type: string): ClientError {
  return new ClientError(`Cannot group updates: unserializable primary key value of type ${type}`, null)
}

// groupUpdatesByRow collects the per-cell updates the table view produces for one
// row, so they can run as a single UPDATE statement.
export function groupUpdatesByRow(updates: TableUpdate[]): UpdateRowGroup[] {
  if (!updates) return []

  const rows = new Map<string, UpdateRowGroup>()

  updates.forEach((update) => {
    const key = JSON.stringify([
      update.schema ?? null,
      update.dataset ?? null,
      update.table,
      [...update.primaryKeys]
        .sort((a, b) => a.column.localeCompare(b.column))
        .map(({ column, value }) => [column, keyValue(value)]),
    ])

    let row = rows.get(key)
    if (!row) {
      row = {
        table: update.table,
        schema: update.schema,
        dataset: update.dataset,
        where: whereFromPrimaryKeys(update.primaryKeys),
        columns: [],
        updates: [],
      }
      rows.set(key, row)
    }
    row.updates.push(update)
    const changed = row.columns.find(({ column }) => column === update.column)
    if (changed) {
      changed.value = update.value
      changed.update = update
    } else {
      row.columns.push({ column: update.column, value: update.value, update })
    }
  })

  return [...rows.values()]
}

// whereFromPrimaryKeys turns the primary keys of an update into an equality map.
// The map has no prototype, so a column named like an object member (e.g.
// "__proto__") is stored as a plain key instead of changing the object.
export function whereFromPrimaryKeys(primaryKeys: TableUpdate['primaryKeys']): Record<string, unknown> {
  const where: Record<string, unknown> = Object.create(null)
  primaryKeys.forEach(({ column, value }) => {
    where[column] = value
  })
  return where
}

// assertPrimaryKeyValues rejects an empty primary key set, because it would render
// a statement without WHERE and touch every row.
function assertPrimaryKeyValues(where: Record<string, unknown>, statement: string) {
  const columns = Object.keys(where)
  if (!columns.length) {
    throw new ClientError(`Cannot build ${statement} statement without primary key values`, null)
  }

  const undefinedColumn = columns.find((column) => where[column] === undefined)
  if (undefinedColumn) {
    throw new ClientError(`Cannot build ${statement} statement with an undefined primary key value for ${undefinedColumn}`, null)
  }
}

// equalityCondition renders "a = ? AND b = ?" for the given columns, collecting
// the values in params.
function equalityCondition(
  where: Record<string, unknown>,
  wrapIdentifier: (identifier: string) => string,
  params: unknown[],
  statement: string
) {
  assertPrimaryKeyValues(where, statement)

  return Object.entries(where).map(([column, value]) => {
    if (value === null) {
      return `${wrapIdentifier(column)} is null`
    }
    params.push(value)
    return `${wrapIdentifier(column)} = ?`
  }).join(' AND ')
}

// qualifiedTable renders the table a row lives in, keeping the schema and dataset
// qualifiers the update carries, in the same order the knex path uses.
function qualifiedTable(
  { table, schema, dataset }: { table: string, schema?: string, dataset?: string },
  wrapIdentifier: (identifier: string) => string
) {
  const qualifier = [schema, dataset].filter((item) => !!item).map(wrapIdentifier).join('.')
  return qualifier ? `${qualifier}.${wrapIdentifier(table)}` : wrapIdentifier(table)
}

// buildRowUpdateStatement renders one UPDATE for one row. Table and column names
// are quoted with the client's wrapIdentifier, and values go through the client's
// normalizeValue, because both differ per database.
export function buildRowUpdateStatement(
  { table, schema, dataset, columns, where }: Pick<UpdateRowGroup, 'table' | 'schema' | 'dataset' | 'columns' | 'where'>,
  { wrapIdentifier, normalizeValue }: {
    wrapIdentifier: (identifier: string) => string,
    normalizeValue?: (value: unknown, update: TableUpdate) => unknown,
  }
): { query: string, params: unknown[] } {
  if (!columns.length) {
    throw new ClientError('Cannot build an UPDATE statement without columns to update', null)
  }

  const params: unknown[] = []

  const assignments = columns.map((column) => {
    params.push(normalizeValue ? normalizeValue(column.value, column.update) : column.value)
    return `${wrapIdentifier(column.column)} = ?`
  })

  const condition = equalityCondition(where, wrapIdentifier, params, 'an UPDATE')

  const target = qualifiedTable({ table, schema, dataset }, wrapIdentifier)
  return { query: `UPDATE ${target} SET ${assignments.join(', ')} WHERE ${condition}`, params }
}

// buildRowSelectStatement reads back one updated row, so a row with several
// changed columns is read once instead of once per column.
export function buildRowSelectStatement(
  { table, schema, dataset, where }: Pick<UpdateRowGroup, 'table' | 'schema' | 'dataset' | 'where'>,
  { wrapIdentifier }: { wrapIdentifier: (identifier: string) => string }
): { query: string, params: unknown[] } {
  const params: unknown[] = []

  const condition = equalityCondition(where, wrapIdentifier, params, 'a SELECT')

  const target = qualifiedTable({ table, schema, dataset }, wrapIdentifier)
  return { query: `select * from ${target} where ${condition}`, params }
}

// withRowContext keeps the original driver error, but says which row failed: a
// save can touch many rows, and a bare constraint error is hard to place.
async function withRowContext<T>(group: UpdateRowGroup, action: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    const target = [group.schema, group.dataset, group.table].filter((item) => !!item).join('.')
    const message = error instanceof Error ? error.message : String(error)
    const wrapped = new ClientError(`Failed to ${action} the row in ${target}: ${message}`, null)
    ;(wrapped as { cause?: unknown }).cause = error
    throw wrapped
  }
}

// executeRowUpdates applies the per-cell updates of a table view: one UPDATE per
// row with every changed column, then one read of that row. The result has one
// entry per update, in the order the caller passed them in, because callers line
// results up with their updates. A row that no longer matches fails the save:
// dropping it would report a change that never reached the database. The one
// exception is an edit that changes a key column, which is read back under the
// new key; callers reload their data in that case.
export async function executeRowUpdates(
  updates: TableUpdate[],
  {
    wrapIdentifier,
    normalizeValue,
    execute,
  }: {
    wrapIdentifier: (identifier: string) => string,
    normalizeValue?: (value: unknown, update: TableUpdate) => unknown,
    execute: (query: string, params: unknown[]) => Promise<{ rows?: unknown[] }>,
  }
): Promise<unknown[]> {
  if (!updates) return []

  const rowsByUpdate = new Map<TableUpdate, unknown>()

  for (const group of groupUpdatesByRow(updates)) {
    const written = buildRowUpdateStatement(group, { wrapIdentifier, normalizeValue })
    await withRowContext(group, 'update', () => execute(written.query, written.params))

    const row = await readRow(group, group.where, { wrapIdentifier, execute })

    if (row === undefined) {
      throw noMatchingRow(group)
    }

    group.updates.forEach((update) => rowsByUpdate.set(update, row))
  }

  return updates
    .map((update) => rowsByUpdate.get(update))
    .filter((row) => row !== undefined)
}

// readRow reads back one row. A key edit cannot be read back under the old key, so
// it is read again under the values the edit wrote, and only counts as a hit when
// that row exists.
async function readRow(
  group: UpdateRowGroup,
  where: Record<string, unknown>,
  {
    wrapIdentifier,
    execute,
  }: {
    wrapIdentifier: (identifier: string) => string,
    execute: (query: string, params: unknown[]) => Promise<{ rows?: unknown[] }>,
  }
): Promise<unknown> {
  const read = buildRowSelectStatement({ ...group, where }, { wrapIdentifier })
  const { rows } = await withRowContext(group, 'read back', () => execute(read.query, read.params))
  const row = Array.isArray(rows) ? rows[0] : undefined
  if (row !== undefined) return row

  const keyColumns = group.columns.filter(({ column }) =>
    Object.prototype.hasOwnProperty.call(group.where, column)
  )
  if (!keyColumns.length) return undefined

  const newWhere: Record<string, unknown> = Object.create(null)
  Object.entries(group.where).forEach(([column, value]) => {
    const edited = keyColumns.find(({ column: editedColumn }) => editedColumn === column)
    newWhere[column] = edited ? edited.value : value
  })
  const reread = buildRowSelectStatement({ ...group, where: newWhere }, { wrapIdentifier })
  const { rows: rowsUnderNewKey } = await withRowContext(group, 'read back', () => execute(reread.query, reread.params))
  return Array.isArray(rowsUnderNewKey) ? rowsUnderNewKey[0] : undefined
}

function noMatchingRow(group: UpdateRowGroup): ClientError {
  const target = [group.schema, group.dataset, group.table].filter((item) => !!item).join('.')
  return new ClientError(
    `No row matched the update on ${target}; it may have been changed or deleted`,
    null
  )
}

// Knex reads any '?' in identifiers as a parameter, so we need to escape any that
// appear. HACK (@day): fixes #1734.
function knexIdentifier(column: string) {
  return column.includes('?') ? column.replaceAll('?', '\\?') : column
}

// knexWhere escapes the primary key column names for the same reason.
function knexWhere(where: Record<string, unknown>): Record<string, unknown> {
  const escaped: Record<string, unknown> = Object.create(null)
  Object.entries(where).forEach(([column, value]) => {
    escaped[knexIdentifier(column)] = value
  })
  return escaped
}

export function buildUpdateQueries(knex, updates: TableUpdate[]) {
  return groupUpdatesByRow(updates).map(({ where, columns, table, dataset, schema }) => {
    assertPrimaryKeyValues(where, 'an UPDATE')

    const updateValues: Record<string, unknown> = Object.create(null)
    columns.forEach(({ column, value }) => {
      updateValues[knexIdentifier(column)] = value
    })

    const target = dataset ? `${dataset}.${table}` : table;
    const query = knex(target)
      .withSchema(schema)
      .where(knexWhere(where))
      .update(updateValues)
      .toQuery()
    return query
  })
}

export function buildSelectQueriesFromUpdates(knex, updates: TableUpdate[]) {
  return updates.map(update => {
    const where = whereFromPrimaryKeys(update.primaryKeys)
    assertPrimaryKeyValues(where, 'a SELECT')

    const table = update.dataset ? `${update.dataset}.${update.table}` : update.table;

    const query = knex(table)
      .withSchema(update.schema)
      .where(knexWhere(where))
      .select('*')
      .toQuery()
    return query
  })
}

interface Releasable {
  release: () => Promise<any>
}

export async function withReleasable<T>(item: Releasable, func: (x: Releasable) => Promise<T>) {
  try {
    return await func(item)
  } finally {
    if (item) {
      await item.release()
    }
  }
}


export async function withClosable<T>(item, func): Promise<T> {
  try {
    return await func(item)
  } finally {
    if (item) {
      await item.close();
    }
  }

}

export function buildDeleteQueries(knex, deletes: TableDelete[]) {
  if (!deletes) return []
  return deletes.map(deleteRow => {
    const where = {}

    deleteRow.primaryKeys.forEach(({ column, value }) => {
      where[column] = value
    })

    const table = deleteRow.dataset ? `${deleteRow.dataset}.${deleteRow.table}` : deleteRow.table;

    return knex(table)
      .withSchema(deleteRow.schema)
      .where(where)
      .delete()
      .toQuery()
  })
}

export function isAllowedReadOnlyQuery (identifiedQueries: IdentifyResult[], readOnlyMode: boolean): boolean {
  return (!readOnlyMode || readOnlyMode && identifiedQueries.every(f => ['LISTING', 'INFORMATION'].includes(f.executionType?.toUpperCase())))
}

export const errorMessages = {
  readOnly: 'Write action(s) not allowed in Read-Only Mode.',
  maxReservedConnections: 'You have reserved the max connections available for manual transactions. Stop one of your active transactions to start a new one.'
}

export async function resolveAWSCredentials(iamOptions: IamAuthOptions): Promise<AWSCredentials> {
  if (iamOptions.accessKeyId && iamOptions.secretAccessKey) {
    return {
      accessKeyId: iamOptions.accessKeyId,
      secretAccessKey: iamOptions.secretAccessKey,
    };
  }

  // Fallback to AWS profile-based credentials
  const provider = fromIni({
    profile: iamOptions.awsProfile || "default",
  });
  return provider();
}

export async function getIAMPassword(iamOptions: IamAuthOptions, hostname: string, port: number, username: string): Promise<string> {
  const {
    awsProfile,
    accessKeyId,
    secretAccessKey,
    authType
  } = iamOptions;

  let { awsRegion: region } = iamOptions;

  let credentials: AwsCredentialIdentity | RuntimeConfigAwsCredentialIdentityProvider;

  if (authType === IamAuthType.Key) {
    credentials = {
      accessKeyId,
      secretAccessKey,
    }
  } else {
    const profileCreds = { profile: awsProfile || "default" };
    credentials = fromIni(profileCreds);
  }

  if (!region) {
    const { configFile } = await loadSharedConfigFiles();
    region = configFile[awsProfile || "default"]?.region;
    if (!region) {
      throw new Error(`Region not found in profile "${awsProfile}" and no region explicitly provided.`);
    }
  }

  const signer = new Signer({
    credentials,
    hostname,
    region,
    port,
    username,
  });

  return  await signer.getAuthToken();
}

export async function refreshTokenIfNeeded(iamOptions: IamAuthOptions, server: any, port: number): Promise<string> {
  if(!iamOptions?.iamAuthenticationEnabled){
    return null
  }

  let resolvedPw: string = null;

  if (iamOptions?.authType === IamAuthType.CLI) {
    resolvedPw = await getAWSCLIToken(
      server.config,
      iamOptions
    );
  } else {
    // TODO (@day): why are we passing in the port like this?!?
    resolvedPw = await getIAMPassword(
      iamOptions,
      server.config.host,
      server.config.port || port,
      server.config.user
    );
  }

  return resolvedPw;
}

export function sanitizeCommandPath(path: string): string {
  if (!path) return path;

  if (platformInfo.isWindows) {
    const escaped = path.replace(/"/g, '""');
    return `"${escaped}"`;
  } else {
    const escaped = path.replace(/'/g, "'\\''");
    return `'${escaped}'`;
  }
}

export async function getAWSCLIToken(server: IDbConnectionServerConfig, options: IamAuthOptions): Promise<string> {
  if (!options?.cliPath) {
    throw new Error('AZ command not specified');
  }

  const extraArgs = []

  if(options.awsProfile){
    extraArgs.push('--profile', options.awsProfile)
  }

  return new Promise<string>((resolve, reject) => {
    const proc = spawn(options.cliPath, [
      'rds',
      'generate-db-auth-token',
      '--hostname',
      server.host,
      '--port',
      server.port.toString(),
      '--region',
      options.awsRegion,
      '--username',
      server.user,
      ...extraArgs
    ], { shell: false });

    let stdout = '';
    let stderr = '';

    proc.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });

    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });

    proc.on('error', (err) => {
      reject(err);
    });

    proc.on('close', (code) => {
      if (code === 0) {
        try {
          resolve(stdout.trim());
        } catch (err) {
          reject(`Failed to parse token JSON: ${err}\nRaw output: ${stdout}`);
        }
      } else {
        reject(`Process exited with code ${code}\nSTDERR: ${stderr}\nSTDOUT: ${stdout}`);
      }
    });
  });
}

/**
 * Rows belonging to the same constraint are identified by the constraint
 * name *and* both tables. Constraint names alone are not unique across a
 * schema in PostgreSQL (they are per-table) or SQLite (pragma ids restart at
 * 0 for every table), so incoming keys from several tables that happen to
 * share a name must not be merged into one bogus composite key.
 */
function foreignKeyGroupId(row: ForeignKeyRow): string {
  return [row.fromSchema, row.fromTable, row.constraintName ?? '', row.toSchema, row.toTable].join('\u0000')
}

function hasOrdinalPosition(row: ForeignKeyRow): boolean {
  return typeof row.ordinalPosition === 'number' && Number.isFinite(row.ordinalPosition)
}

/**
 * Group per-column foreign key rows into `TableKey`s.
 *
 * - One `TableKey` per constraint, in order of first appearance.
 * - Single-column keys expose `fromColumn` / `toColumn` as strings; composite
 *   keys expose them as arrays, paired by index, and set `isComposite`.
 * - Column order follows `ordinalPosition` when every row has one, else input order.
 */
export function groupForeignKeyRows(rows: ForeignKeyRow[]): TableKey[] {
  const groups = new Map<string, ForeignKeyRow[]>()

  for (const row of rows) {
    const id = foreignKeyGroupId(row)
    const group = groups.get(id)
    if (group) {
      group.push(row)
    } else {
      groups.set(id, [row])
    }
  }

  return Array.from(groups.values()).map((parts) => {
    const ordered = parts.every(hasOrdinalPosition)
      ? _.sortBy(parts, (p) => p.ordinalPosition)
      : parts
    const first = ordered[0]
    const isComposite = ordered.length > 1

    return {
      constraintName: first.constraintName,
      fromSchema: first.fromSchema,
      fromTable: first.fromTable,
      fromColumn: isComposite ? ordered.map((p) => p.fromColumn) : first.fromColumn,
      toSchema: first.toSchema,
      toTable: first.toTable,
      toColumn: isComposite ? ordered.map((p) => p.toColumn) : first.toColumn,
      onUpdate: first.onUpdate,
      onDelete: first.onDelete,
      isComposite,
    }
  })
}
