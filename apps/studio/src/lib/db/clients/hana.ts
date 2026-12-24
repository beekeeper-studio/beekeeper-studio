import _ from 'lodash';
import knexlib from 'knex';
import rawLog from '@bksLogger';
import { IdentifyResult } from 'sql-query-identifier/lib/defines';
import { IDbConnectionServer } from '@/lib/db/backendTypes';
import { BasicDatabaseClient, ExecutionContext, QueryLogOptions } from '@/lib/db/clients/BasicDatabaseClient';
import { DatabaseElement, IDbConnectionDatabase } from '@/lib/db/types';
import {
  BksField,
  BksFieldType,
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
  RoutineType,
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
import { ForeignKeyRow, IndexColumn, TableKey } from '@shared/lib/dialects/models';
import { ChangeBuilderBase } from '@shared/lib/sql/change_builder/ChangeBuilderBase';
import { HanaChangeBuilder } from '@shared/lib/sql/change_builder/HanaChangeBuilder';
import { HanaData } from '@shared/lib/dialects/hana';
import Client_Hana from '@shared/lib/knex-hana';
import { GenericBinaryTranscoder } from '@/lib/db/serialization/transcoders';
import {
  buildDeleteQueries,
  buildInsertQueries,
  buildSchemaFilter,
  buildSelectQueriesFromUpdates,
  buildUpdateQueries,
  errorMessages,
  escapeString,
} from '@/lib/db/clients/utils';
import { createCancelablePromise, isListFilter, joinFilters } from '@/common/utils';
import { errors } from '@/lib/errors';
import BksConfig from '@/common/bksConfig';
import {
  BINARY_TYPE_CODES,
  HanaColumnMeta,
  HanaPool,
  HanaRawExecutionResult,
  HanaTypeCode,
  PooledHanaConnection,
} from './hana/HanaPool';
import { HanaCursor } from './hana/HanaCursor';

const log = rawLog.scope('hana');
const D = HanaData;

export const HANA_SYSTEM_SCHEMAS = [
  'SYS',
  '_SYS_AFL',
  '_SYS_AUDIT',
  '_SYS_BI',
  '_SYS_DI',
  '_SYS_EPM',
  '_SYS_REPO',
  '_SYS_RT',
  '_SYS_SECURITY',
  '_SYS_STATISTICS',
  '_SYS_TASK',
  '_SYS_TELEMETRY',
  '_SYS_WORKLOAD_REPLAY',
  '_SYS_XS',
  'SAP_REST_API',
  'SYS_STREAMING',
  'UIS',
];

const ALLOWED_FILTER_OPERATORS = new Set([
  '=',
  '!=',
  '<>',
  '<',
  '<=',
  '>',
  '>=',
  'like',
  'not like',
  'in',
  'not in',
  'is',
  'is not',
]);

const BINARY_DATA_TYPES = new Set([
  'BINARY',
  'VARBINARY',
  'BLOB',
  'BINTEXT',
  'ST_GEOMETRY',
  'ST_POINT',
]);

const hanaContext = {
  getExecutionContext(): ExecutionContext {
    return null;
  },
  logQuery(_query: string, _options: QueryLogOptions, _context: ExecutionContext): Promise<number | string> {
    return null;
  },
};

export interface HanaDriverResult {
  columns: HanaColumnMeta[];
  rows: any[][];
  affectedRows: number;
  arrayMode: true;
  info?: IdentifyResult;
}

export function parseSchemaFilterList(raw?: string | null): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export function stripHanaTrailingSemicolon(sql: string, info?: IdentifyResult): string {
  const trimmed = sql.trimEnd();
  if (!trimmed.endsWith(';')) return trimmed;
  // Keep trailing semicolon on anonymous DO blocks and CREATE PROCEDURE / FUNCTION / TRIGGER blocks
  if (info?.executionType === 'ANON_BLOCK' || /\bEND\s*;$/i.test(trimmed)) {
    return trimmed;
  }
  return trimmed.slice(0, -1).trimEnd();
}

export function formatHanaColumnType(dataType: string, length?: number | null, scale?: number | null): string {
  const upper = (dataType || '').toUpperCase();
  if (['DECIMAL', 'SMALLDECIMAL'].includes(upper) && length != null && length > 0) {
    return scale != null && scale > 0 ? `${upper}(${length}, ${scale})` : `${upper}(${length})`;
  }
  if (['NVARCHAR', 'VARCHAR', 'NCHAR', 'CHAR', 'VARBINARY', 'BINARY', 'ALPHANUM', 'SHORTTEXT', 'REAL_VECTOR'].includes(upper) && length != null && length > 0) {
    return `${upper}(${length})`;
  }
  return upper || dataType;
}

export function buildHanaSelectTopQuery(
  table: string,
  offset: number | null | undefined,
  limit: number | null | undefined,
  orderBy: OrderBy[] | undefined,
  filters: string | TableFilter[] | undefined,
  schema: string | undefined,
  columns: ExtendedTableColumn[] = [],
  selects: string[] = ['*'],
  count = false
): { query: string; params: any[] } {
  const params: any[] = [];
  let filterSql = '';

  if (typeof filters === 'string' && filters.trim().length > 0) {
    filterSql = `WHERE ${D.wrapLiteral(filters)}`;
  } else if (Array.isArray(filters) && filters.length > 0) {
    const clauses = filters.map((item) => {
      const normalizedOp = (item.type || '=').trim().toLowerCase();
      if (!ALLOWED_FILTER_OPERATORS.has(normalizedOp)) {
        throw new Error(`Unsupported SAP HANA filter operator: ${item.type}`);
      }
      const col = columns.find((c) => c.columnName === item.field);
      const isBinary = col?.dataType && BINARY_DATA_TYPES.has(col.dataType.toUpperCase().replace(/\(.*\)/, ''));
      const fieldExpr = isBinary
        ? `BINTOHEX(${D.wrapIdentifier(item.field)})`
        : D.wrapIdentifier(item.field);

      if (normalizedOp === 'is' || normalizedOp === 'is not') {
        return `${fieldExpr} ${normalizedOp.toUpperCase()} NULL`;
      }
      if (isListFilter(normalizedOp)) {
        const values = Array.isArray(item.value) ? item.value : [item.value];
        const placeholders = values.map((v) => {
          params.push(v);
          return '?';
        });
        return `${fieldExpr} ${normalizedOp.toUpperCase()} (${placeholders.join(', ')})`;
      }
      params.push(item.value);
      return `${fieldExpr} ${normalizedOp.toUpperCase()} ?`;
    });
    filterSql = `WHERE ${joinFilters(clauses, filters)}`;
  }

  let orderSql = '';
  if (!count && orderBy && orderBy.length > 0) {
    orderSql =
      'ORDER BY ' +
      orderBy
        .map((item: any) => {
          if (_.isObject(item)) {
            const dir = String((item as OrderBy).dir || 'ASC').toUpperCase() === 'DESC' ? 'DESC' : 'ASC';
            return `${D.wrapIdentifier((item as OrderBy).field)} ${dir}`;
          }
          return D.wrapIdentifier(String(item));
        })
        .join(', ');
  }

  const selectExpr = count
    ? 'COUNT(*) AS "TOTAL"'
    : selects.map((s) => (s === '*' ? '*' : D.wrapIdentifier(s))).join(', ');

  const qualifiedTable = schema
    ? `${D.wrapIdentifier(schema)}.${D.wrapIdentifier(table)}`
    : D.wrapIdentifier(table);

  // SAP HANA requires LIMIT whenever OFFSET is specified; never emit OFFSET without LIMIT.
  let limitSql = '';
  if (!count && typeof limit === 'number' && Number.isFinite(limit) && limit >= 0) {
    limitSql = `LIMIT ${Math.floor(limit)}`;
    if (typeof offset === 'number' && Number.isFinite(offset) && offset > 0) {
      limitSql += ` OFFSET ${Math.floor(offset)}`;
    }
  }

  const query = [
    `SELECT ${selectExpr}`,
    `FROM ${qualifiedTable}`,
    filterSql,
    orderSql,
    limitSql,
  ]
    .filter((part) => part.length > 0)
    .join('\n');

  return { query, params };
}

export class HanaClient extends BasicDatabaseClient<HanaDriverResult, PooledHanaConnection> {
  pool: HanaPool | null = null;
  _defaultSchema: string | null = null;
  _version = 'SAP HANA';

  constructor(server: IDbConnectionServer, database: IDbConnectionDatabase) {
    super(null, hanaContext, server, database);
    // 'oracle' keeps DO BEGIN ... END; blocks intact, treats EXPLAIN PLAN as INFORMATION,
    // and blocks CALL / UPSERT / RENAME in Read-Only Mode.
    this.dialect = 'oracle';
    this.readOnlyMode = server?.config?.readOnlyMode || false;
    this.transcoders = [GenericBinaryTranscoder];
    this.knex = knexlib({ client: Client_Hana as any });
  }

  wrapIdentifier = D.wrapIdentifier;

  private get hanaConfig() {
    return BksConfig?.db?.hana || {
      maxConnections: 8,
      idleTimeout: 60000,
      connectionTimeout: 30000,
      fetchSize: 10000,
      packetSizeLimit: 1048576,
      maxCatalogObjects: 50000,
      maxReservedConnections: 2,
    };
  }

  private get configuredSchemas(): string[] {
    return parseSchemaFilterList(this.server?.config?.hanaOptions?.schemaFilter);
  }

  private get includeSystemSchemas(): boolean {
    return Boolean(this.server?.config?.hanaOptions?.includeSystemSchemas);
  }

  private buildSchemaWhereClause(columnName: string, filter?: FilterOptions | SchemaFilterOptions | null): string {
    const clauses: string[] = [];

    const explicitFilter = buildSchemaFilter(filter, columnName, this.wrapIdentifier);
    if (explicitFilter) {
      clauses.push(explicitFilter);
    } else if (this.configuredSchemas.length > 0) {
      const list = this.configuredSchemas.map((s) => `'${escapeString(s)}'`).join(', ');
      clauses.push(`${this.wrapIdentifier(columnName)} IN (${list})`);
    } else if (!this.includeSystemSchemas) {
      const excluded = HANA_SYSTEM_SCHEMAS.map((s) => `'${escapeString(s)}'`).join(', ');
      clauses.push(`${this.wrapIdentifier(columnName)} NOT IN (${excluded})`);
    }

    return clauses.join(' AND ');
  }

  async getBuilder(table: string, schema?: string): Promise<ChangeBuilderBase> {
    const resolvedSchema = schema || (await this.defaultSchema()) || undefined;
    let existingColumns: ExtendedTableColumn[] = [];
    if (this.pool && table) {
      try {
        existingColumns = await this.listTableColumns(table, resolvedSchema);
      } catch (err) {
        log.debug('Could not load existing columns for HanaChangeBuilder:', err);
      }
    }
    return new HanaChangeBuilder(table, resolvedSchema, existingColumns);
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
    };
  }

  async connect(): Promise<void> {
    await super.connect();

    const cfg = this.hanaConfig;
    this.pool = new HanaPool(
      this.server.config,
      this.database?.database,
      {
        maxConnections: cfg.maxConnections || 8,
        idleTimeout: cfg.idleTimeout || 60000,
        connectionTimeout: cfg.connectionTimeout || 30000,
        fetchSize: cfg.fetchSize || 10000,
        packetSizeLimit: cfg.packetSizeLimit || 1048576,
      },
      Boolean(this.server.sshTunnel)
    );

    // Open and validate initial connection, capturing handshake metadata
    await this.pool.withConnection(async (conn) => {
      const hs = conn.handshake;
      if (hs.fullVersionString) {
        this._version = hs.cloudVersionString
          ? `SAP HANA Cloud ${hs.cloudVersionString} (${hs.fullVersionString})`
          : `SAP HANA ${hs.fullVersionString}`;
      }
      const schemaRes = await this.pool.executeOnConnection(conn, 'SELECT CURRENT_SCHEMA FROM DUMMY');
      this._defaultSchema = schemaRes.rows[0]?.[0] || this.server.config.user?.toUpperCase() || null;

      if (!hs.fullVersionString) {
        try {
          const verRes = await this.pool.executeOnConnection(conn, 'SELECT VERSION FROM SYS.M_DATABASE');
          if (verRes.rows[0]?.[0]) {
            this._version = `SAP HANA ${verRes.rows[0][0]}`;
          }
        } catch {
          // Restricted users may not have access to SYS.M_DATABASE
        }
      }
    });

    this.database.connected = true;
  }

  async disconnect(): Promise<void> {
    for (const tabId of Array.from(this.reservedConnections.keys())) {
      const conn = this.popConnection(tabId);
      if (conn) this.pool?.evict(conn);
    }
    if (this.pool) {
      await this.pool.drain();
      this.pool = null;
    }
    this.database.connected = false;
    await super.disconnect();
  }

  protected async checkIsConnected(): Promise<boolean> {
    if (!this.pool) return false;
    try {
      await this.pool.withConnection(async (conn) => {
        await this.pool.executeOnConnection(conn, 'SELECT 1 FROM DUMMY');
      });
      return true;
    } catch {
      return false;
    }
  }

  async versionString(): Promise<string> {
    return this._version;
  }

  async defaultSchema(): Promise<string | null> {
    return this._defaultSchema;
  }

  async listCharsets(): Promise<string[]> {
    return ['UTF8'];
  }

  async getDefaultCharset(): Promise<string> {
    return 'UTF8';
  }

  async listCollations(_charset: string): Promise<string[]> {
    return [];
  }

  async createDatabase(_databaseName: string, _charset: string, _collation: string): Promise<string> {
    throw new Error('Creating SAP HANA tenant databases is not supported directly from Beekeeper Studio.');
  }

  async createDatabaseSQL(): Promise<string> {
    return 'CREATE DATABASE my_tenant SYSTEM USER PASSWORD "StrongPassword1!";';
  }

  private toRowObjects(qr: HanaDriverResult): Record<string, any>[] {
    return qr.rows.map((row) => {
      const obj: Record<string, any> = {};
      qr.columns.forEach((col, idx) => {
        obj[col.name] = row[idx];
      });
      return obj;
    });
  }

  private async execCatalog(sql: string, params?: any[], options: Record<string, any> = {}): Promise<Record<string, any>[]> {
    const qr = await this.driverExecuteSingle(sql, { params, overrideReadonly: true, ...options });
    return this.toRowObjects(qr);
  }

  async listDatabases(filter?: DatabaseFilterOptions): Promise<string[]> {
    const fallbackName =
      this.database?.database?.trim() ||
      this.pool?.lastHandshake?.systemId ||
      'HANA';

    let dbs: string[] = [];
    // SYS.M_DATABASES only exists in SystemDB and requires DATABASE ADMIN
    try {
      const rows = await this.execCatalog(
        `SELECT DATABASE_NAME FROM SYS.M_DATABASES WHERE ACTIVE_STATUS = 'YES' ORDER BY DATABASE_NAME`
      );
      dbs = rows.map((r) => String(r.DATABASE_NAME)).filter(Boolean);
    } catch {
      try {
        const rows = await this.execCatalog('SELECT DATABASE_NAME FROM SYS.M_DATABASE');
        dbs = rows.map((r) => String(r.DATABASE_NAME)).filter(Boolean);
      } catch {
        dbs = [fallbackName];
      }
    }

    if (!dbs.length) {
      dbs = [fallbackName];
    }

    if (filter?.only?.length) {
      dbs = dbs.filter((d) => filter.only.includes(d));
    }
    if (filter?.ignore?.length) {
      dbs = dbs.filter((d) => !filter.ignore.includes(d));
    }
    return _.uniq(dbs);
  }

  async listSchemas(filter?: SchemaFilterOptions): Promise<string[]> {
    const whereClause = this.buildSchemaWhereClause('SCHEMA_NAME', filter);
    try {
      const sql = `
        SELECT SCHEMA_NAME
        FROM SYS.SCHEMAS
        ${whereClause ? `WHERE ${whereClause}` : ''}
        ORDER BY SCHEMA_NAME
      `;
      const rows = await this.execCatalog(sql);
      return rows.map((r) => String(r.SCHEMA_NAME));
    } catch (err) {
      log.debug('SYS.SCHEMAS denied or failed, falling back to SYS.TABLES:', err);
      try {
        const sql = `
          SELECT DISTINCT SCHEMA_NAME
          FROM SYS.TABLES
          WHERE IS_USER_DEFINED_TYPE = 'FALSE' AND IS_TEMPORARY = 'FALSE'
          ${whereClause ? `AND ${whereClause}` : ''}
          ORDER BY SCHEMA_NAME
        `;
        const rows = await this.execCatalog(sql);
        return rows.map((r) => String(r.SCHEMA_NAME));
      } catch {
        return this._defaultSchema ? [this._defaultSchema] : [];
      }
    }
  }

  async listTables(filter?: FilterOptions): Promise<TableOrView[]> {
    const conditions = [
      `IS_USER_DEFINED_TYPE = 'FALSE'`,
      `IS_TEMPORARY = 'FALSE'`,
    ];
    const schemaClause = this.buildSchemaWhereClause('SCHEMA_NAME', filter);
    if (schemaClause) conditions.push(schemaClause);
    if (filter?.tables?.length) {
      conditions.push(`TABLE_NAME IN (${filter.tables.map((t) => `'${escapeString(t)}'`).join(', ')})`);
    }
    const maxCap = this.hanaConfig.maxCatalogObjects;
    const limitClause = maxCap && maxCap > 0 ? `LIMIT ${Math.floor(maxCap)}` : '';

    const sql = `
      SELECT SCHEMA_NAME, TABLE_NAME, TABLE_TYPE
      FROM SYS.TABLES
      WHERE ${conditions.join(' AND ')}
      ORDER BY SCHEMA_NAME, TABLE_NAME
      ${limitClause}
    `;
    const rows = await this.execCatalog(sql);
    return rows.map((row) => ({
      schema: row.SCHEMA_NAME,
      name: row.TABLE_NAME,
      entityType: 'table' as const,
      tabletype: row.TABLE_TYPE,
    }));
  }

  async listViews(filter?: FilterOptions): Promise<TableOrView[]> {
    const conditions: string[] = [];
    const schemaClause = this.buildSchemaWhereClause('SCHEMA_NAME', filter);
    if (schemaClause) conditions.push(schemaClause);
    const maxCap = this.hanaConfig.maxCatalogObjects;
    const limitClause = maxCap && maxCap > 0 ? `LIMIT ${Math.floor(maxCap)}` : '';

    // Never SELECT * on SYS.VIEWS because DEFINITION is an NCLOB
    const sql = `
      SELECT SCHEMA_NAME, VIEW_NAME
      FROM SYS.VIEWS
      ${conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''}
      ORDER BY SCHEMA_NAME, VIEW_NAME
      ${limitClause}
    `;
    const rows = await this.execCatalog(sql);
    return rows.map((row) => ({
      schema: row.SCHEMA_NAME,
      name: row.VIEW_NAME,
      entityType: 'view' as const,
    }));
  }

  async listMaterializedViews(_filter?: FilterOptions): Promise<TableOrView[]> {
    return [];
  }

  async listMaterializedViewColumns(table: string, schema?: string): Promise<TableColumn[]> {
    return await this.listTableColumns(table, schema);
  }

  async listRoutines(filter?: FilterOptions): Promise<Routine[]> {
    const schemaClause = this.buildSchemaWhereClause('SCHEMA_NAME', filter);
    const maxCap = this.hanaConfig.maxCatalogObjects;
    const limitClause = maxCap && maxCap > 0 ? `LIMIT ${Math.floor(maxCap)}` : '';

    // Never SELECT DEFINITION NCLOB during routine listings
    const procSql = `
      SELECT SCHEMA_NAME, PROCEDURE_NAME, PROCEDURE_OID
      FROM SYS.PROCEDURES
      ${schemaClause ? `WHERE ${schemaClause}` : ''}
      ORDER BY SCHEMA_NAME, PROCEDURE_NAME
      ${limitClause}
    `;
    const funcSql = `
      SELECT SCHEMA_NAME, FUNCTION_NAME, FUNCTION_OID
      FROM SYS.FUNCTIONS
      ${schemaClause ? `WHERE ${schemaClause}` : ''}
      ORDER BY SCHEMA_NAME, FUNCTION_NAME
      ${limitClause}
    `;

    const routines: Routine[] = [];
    try {
      const procs = await this.execCatalog(procSql);
      for (const row of procs) {
        routines.push({
          id: String(row.PROCEDURE_OID ?? `${row.SCHEMA_NAME}.${row.PROCEDURE_NAME}`),
          name: row.PROCEDURE_NAME,
          schema: row.SCHEMA_NAME,
          type: 'procedure' as RoutineType,
          returnType: '',
          entityType: 'routine',
        });
      }
    } catch (err) {
      log.debug('Unable to list SAP HANA procedures:', err);
    }

    try {
      const funcs = await this.execCatalog(funcSql);
      for (const row of funcs) {
        routines.push({
          id: String(row.FUNCTION_OID ?? `${row.SCHEMA_NAME}.${row.FUNCTION_NAME}`),
          name: row.FUNCTION_NAME,
          schema: row.SCHEMA_NAME,
          type: 'function' as RoutineType,
          returnType: '',
          entityType: 'routine',
        });
      }
    } catch (err) {
      log.debug('Unable to list SAP HANA functions:', err);
    }

    return routines;
  }

  async listTableColumns(table?: string, schema?: string): Promise<ExtendedTableColumn[]> {
    // Guard against unfiltered SYS.TABLE_COLUMNS scans (millions of rows on S/4HANA)
    if (!table) {
      return [];
    }
    const targetSchema = schema || (await this.defaultSchema());
    const params = targetSchema ? [targetSchema, table] : [table];
    const schemaPred = targetSchema ? 'SCHEMA_NAME = ? AND ' : '';

    const tableColSql = `
      SELECT
        SCHEMA_NAME,
        TABLE_NAME,
        COLUMN_NAME,
        DATA_TYPE_NAME,
        LENGTH,
        SCALE,
        IS_NULLABLE,
        DEFAULT_VALUE,
        POSITION,
        COMMENTS,
        GENERATION_TYPE
      FROM SYS.TABLE_COLUMNS
      WHERE ${schemaPred}TABLE_NAME = ? AND IS_HIDDEN = 'FALSE'
      ORDER BY POSITION
    `;
    let rows = await this.execCatalog(tableColSql, params);

    // Beekeeper Studio invokes listTableColumns for both tables and views;
    // HANA stores view columns separately in SYS.VIEW_COLUMNS.
    if (rows.length === 0) {
      const viewColSql = `
        SELECT
          SCHEMA_NAME,
          VIEW_NAME AS TABLE_NAME,
          COLUMN_NAME,
          DATA_TYPE_NAME,
          LENGTH,
          SCALE,
          IS_NULLABLE,
          DEFAULT_VALUE,
          POSITION,
          COMMENTS,
          NULL AS GENERATION_TYPE
        FROM SYS.VIEW_COLUMNS
        WHERE ${schemaPred}VIEW_NAME = ?
        ORDER BY POSITION
      `;
      rows = await this.execCatalog(viewColSql, params);
    }

    return rows.map((row) => {
      const dataType = formatHanaColumnType(row.DATA_TYPE_NAME, row.LENGTH, row.SCALE);
      const generationType = row.GENERATION_TYPE ? String(row.GENERATION_TYPE) : '';
      const isGenerated = generationType.length > 0 && generationType !== 'NONE';
      return {
        ordinalPosition: Number(row.POSITION),
        schemaName: row.SCHEMA_NAME,
        tableName: row.TABLE_NAME,
        columnName: row.COLUMN_NAME,
        dataType,
        nullable: row.IS_NULLABLE === 'TRUE',
        defaultValue: row.DEFAULT_VALUE ?? null,
        hasDefault: !_.isNil(row.DEFAULT_VALUE),
        comment: row.COMMENTS ?? undefined,
        generated: isGenerated,
        extra: isGenerated ? generationType : undefined,
        bksField: this.parseTableColumn({
          COLUMN_NAME: row.COLUMN_NAME,
          DATA_TYPE_NAME: row.DATA_TYPE_NAME,
        }),
      };
    });
  }

  async listTableIndexes(table: string, schema?: string): Promise<TableIndex[]> {
    const targetSchema = schema || (await this.defaultSchema());
    const params = targetSchema ? [targetSchema, table] : [table];
    const schemaPred = targetSchema ? 'i.SCHEMA_NAME = ? AND ' : '';

    const sql = `
      SELECT
        i.SCHEMA_NAME,
        i.TABLE_NAME,
        i.INDEX_NAME,
        i.INDEX_TYPE,
        i.CONSTRAINT,
        ic.COLUMN_NAME,
        ic.POSITION,
        ic.ASCENDING_ORDER
      FROM SYS.INDEXES i
      JOIN SYS.INDEX_COLUMNS ic
        ON i.SCHEMA_NAME = ic.SCHEMA_NAME
       AND i.TABLE_NAME = ic.TABLE_NAME
       AND i.INDEX_NAME = ic.INDEX_NAME
      WHERE ${schemaPred}i.TABLE_NAME = ?
      ORDER BY i.INDEX_NAME, ic.POSITION
    `;

    const rows = await this.execCatalog(sql, params);
    const grouped = _.groupBy(rows, (r) => `${r.SCHEMA_NAME}.${r.INDEX_NAME}`);

    return Object.values(grouped).map((group) => {
      const first = group[0];
      const constraint = String(first.CONSTRAINT || '').toUpperCase();
      const isPrimary = constraint === 'PRIMARY_KEY';
      const isUnique =
        isPrimary ||
        constraint === 'UNIQUE' ||
        constraint === 'NOT_NULL_UNIQUE' ||
        String(first.INDEX_TYPE || '').toUpperCase().includes('UNIQUE');

      const columns: IndexColumn[] = group
        .sort((a, b) => Number(a.POSITION) - Number(b.POSITION))
        .map((c) => ({
          name: c.COLUMN_NAME,
          order: c.ASCENDING_ORDER === 'FALSE' ? 'DESC' : 'ASC',
        }));

      return {
        id: `${first.SCHEMA_NAME}.${first.INDEX_NAME}`,
        table: first.TABLE_NAME,
        schema: first.SCHEMA_NAME,
        name: first.INDEX_NAME,
        columns,
        unique: isUnique,
        primary: isPrimary,
      };
    });
  }

  async listTableTriggers(table: string, schema?: string): Promise<TableTrigger[]> {
    const targetSchema = schema || (await this.defaultSchema());
    const params = targetSchema ? [targetSchema, table] : [table];
    const schemaPred = targetSchema ? 'SUBJECT_TABLE_SCHEMA = ? AND ' : '';

    const sql = `
      SELECT
        SCHEMA_NAME,
        TRIGGER_NAME,
        SUBJECT_TABLE_NAME,
        TRIGGER_ACTION_TIME,
        TRIGGER_EVENT,
        DEFINITION
      FROM SYS.TRIGGERS
      WHERE ${schemaPred}SUBJECT_TABLE_NAME = ?
      ORDER BY TRIGGER_NAME
    `;
    try {
      const rows = await this.execCatalog(sql, params);
      return rows.map((row) => ({
        name: row.TRIGGER_NAME,
        timing: row.TRIGGER_ACTION_TIME || '',
        manipulation: row.TRIGGER_EVENT || '',
        action: row.DEFINITION || '',
        condition: null,
        table: row.SUBJECT_TABLE_NAME,
        schema: row.SCHEMA_NAME,
      }));
    } catch (err) {
      log.debug('Unable to list SAP HANA triggers:', err);
      return [];
    }
  }

  async getPrimaryKeys(table: string, schema?: string): Promise<PrimaryKeyColumn[]> {
    const targetSchema = schema || (await this.defaultSchema());
    const params = targetSchema ? [targetSchema, table] : [table];
    const schemaPred = targetSchema ? 'SCHEMA_NAME = ? AND ' : '';

    const sql = `
      SELECT COLUMN_NAME, POSITION
      FROM SYS.CONSTRAINTS
      WHERE ${schemaPred}TABLE_NAME = ? AND IS_PRIMARY_KEY = 'TRUE'
      ORDER BY POSITION
    `;
    const rows = await this.execCatalog(sql, params);
    return rows.map((r) => ({
      columnName: r.COLUMN_NAME,
      position: Number(r.POSITION),
    }));
  }

  async getPrimaryKey(table: string, schema?: string): Promise<string | null> {
    const all = await this.getPrimaryKeys(table, schema);
    return all.length === 1 ? all[0].columnName : null;
  }

  protected parseForeignKeyRow(row: any): ForeignKeyRow {
    return {
      constraintName: row.CONSTRAINT_NAME != null ? String(row.CONSTRAINT_NAME) : undefined,
      fromSchema: row.SCHEMA_NAME ?? '',
      fromTable: row.TABLE_NAME,
      fromColumn: row.COLUMN_NAME,
      toSchema: row.REFERENCED_SCHEMA_NAME ?? '',
      toTable: row.REFERENCED_TABLE_NAME,
      toColumn: row.REFERENCED_COLUMN_NAME,
      ordinalPosition: row.POSITION != null ? Number(row.POSITION) : undefined,
      onUpdate: row.UPDATE_RULE ?? undefined,
      onDelete: row.DELETE_RULE ?? undefined,
    };
  }

  async getOutgoingKeys(table: string, schema?: string): Promise<TableKey[]> {
    const targetSchema = schema || (await this.defaultSchema());
    const params = targetSchema ? [targetSchema, table] : [table];
    const schemaPred = targetSchema ? 'SCHEMA_NAME = ? AND ' : '';

    const sql = `
      SELECT
        CONSTRAINT_NAME,
        SCHEMA_NAME,
        TABLE_NAME,
        COLUMN_NAME,
        REFERENCED_SCHEMA_NAME,
        REFERENCED_TABLE_NAME,
        REFERENCED_COLUMN_NAME,
        POSITION,
        UPDATE_RULE,
        DELETE_RULE
      FROM SYS.REFERENTIAL_CONSTRAINTS
      WHERE ${schemaPred}TABLE_NAME = ?
      ORDER BY CONSTRAINT_NAME, POSITION
    `;
    const rows = await this.execCatalog(sql, params);
    return this.parseForeignKeys(rows);
  }

  async getIncomingKeys(table: string, schema?: string): Promise<TableKey[]> {
    const targetSchema = schema || (await this.defaultSchema());
    const params = targetSchema ? [targetSchema, table] : [table];
    const schemaPred = targetSchema ? 'REFERENCED_SCHEMA_NAME = ? AND ' : '';

    const sql = `
      SELECT
        CONSTRAINT_NAME,
        SCHEMA_NAME,
        TABLE_NAME,
        COLUMN_NAME,
        REFERENCED_SCHEMA_NAME,
        REFERENCED_TABLE_NAME,
        REFERENCED_COLUMN_NAME,
        POSITION,
        UPDATE_RULE,
        DELETE_RULE
      FROM SYS.REFERENTIAL_CONSTRAINTS
      WHERE ${schemaPred}REFERENCED_TABLE_NAME = ?
      ORDER BY SCHEMA_NAME, TABLE_NAME, CONSTRAINT_NAME, POSITION
    `;
    const rows = await this.execCatalog(sql, params);
    return this.parseForeignKeys(rows);
  }

  async getTableReferences(table: string, schema?: string): Promise<string[]> {
    const keys = await this.getOutgoingKeys(table, schema);
    return _.uniq(keys.map((k) => k.toTable));
  }

  async getTableProperties(table: string, schema?: string): Promise<TableProperties | null> {
    const targetSchema = schema || (await this.defaultSchema());
    const [relations, indexes, triggers] = await Promise.all([
      this.getTableKeys(table, targetSchema),
      this.listTableIndexes(table, targetSchema),
      this.listTableTriggers(table, targetSchema),
    ]);

    let description: string | undefined;
    let size: number | undefined;
    try {
      const metaRows = await this.execCatalog(
        `SELECT COMMENTS FROM SYS.TABLES WHERE SCHEMA_NAME = ? AND TABLE_NAME = ?`,
        [targetSchema, table]
      );
      if (metaRows[0]?.COMMENTS) {
        description = String(metaRows[0].COMMENTS);
      }
    } catch {
      // ignore
    }

    try {
      const sizeRows = await this.execCatalog(
        `SELECT TABLE_SIZE FROM SYS.M_TABLES WHERE SCHEMA_NAME = ? AND TABLE_NAME = ?`,
        [targetSchema, table]
      );
      if (sizeRows[0]?.TABLE_SIZE != null) {
        size = Number(sizeRows[0].TABLE_SIZE);
      }
    } catch {
      // M_TABLES may be restricted for non-monitoring users
    }

    return {
      description,
      size,
      indexes,
      relations,
      triggers,
    };
  }

  async getTableLength(table?: string, schema?: string): Promise<number> {
    if (!table) return 0;
    const targetSchema = schema || (await this.defaultSchema());
    try {
      const rows = await this.execCatalog(
        `SELECT RECORD_COUNT FROM SYS.M_TABLES WHERE SCHEMA_NAME = ? AND TABLE_NAME = ?`,
        [targetSchema, table]
      );
      if (rows[0]?.RECORD_COUNT != null) {
        return Number(rows[0].RECORD_COUNT);
      }
    } catch {
      // Fall back to COUNT(*) when M_TABLES is unavailable or table is a view
    }

    try {
      const qualified = targetSchema
        ? `${this.wrapIdentifier(targetSchema)}.${this.wrapIdentifier(table)}`
        : this.wrapIdentifier(table);
      const rows = await this.execCatalog(`SELECT COUNT(*) AS "TOTAL" FROM ${qualified}`);
      return Number(rows[0]?.TOTAL || 0);
    } catch {
      return 0;
    }
  }

  async getQuerySelectTop(table: string, limit: number, schema?: string): Promise<string> {
    const qualified = schema
      ? `${this.wrapIdentifier(schema)}.${this.wrapIdentifier(table)}`
      : this.wrapIdentifier(table);
    return `SELECT * FROM ${qualified} LIMIT ${Math.floor(limit)}`;
  }

  async getTableCreateScript(table: string, schema?: string): Promise<string> {
    const targetSchema = schema || (await this.defaultSchema());
    // Wrap object name in double quotes inside the string arg so mixed-case and ABAP `/NS/TABLE` names work
    const quotedObj = `"${table.replaceAll(/"/g, '""')}"`;

    try {
      const rows = await this.execCatalog(
        `CALL SYS.GET_OBJECT_DEFINITION(?, ?)`,
        [targetSchema, quotedObj],
        { maxLobBytes: Infinity }
      );
      const ddl = rows
        .map((r) => r.OBJECT_CREATION_STATEMENT)
        .filter((s) => typeof s === 'string' && s.trim().length > 0)
        .join(';\n\n');
      if (ddl) {
        return ddl.endsWith(';') ? ddl : `${ddl};`;
      }
    } catch (err) {
      log.debug('SYS.GET_OBJECT_DEFINITION unavailable, synthesizing DDL fallback:', err);
    }

    // Fallback: synthesize CREATE COLUMN TABLE DDL from catalog metadata
    const [columns, pks] = await Promise.all([
      this.listTableColumns(table, targetSchema),
      this.getPrimaryKeys(table, targetSchema),
    ]);
    const colDefs = columns.map((c) => {
      const parts = [
        `  ${this.wrapIdentifier(c.columnName)} ${c.dataType}`,
        c.defaultValue != null ? `DEFAULT ${c.defaultValue}` : null,
        c.nullable === false ? 'NOT NULL' : null,
        c.comment ? `COMMENT ${D.escapeString(c.comment, true)}` : null,
      ].filter(Boolean);
      return parts.join(' ');
    });
    if (pks.length > 0) {
      const pkCols = pks
        .sort((a, b) => a.position - b.position)
        .map((p) => this.wrapIdentifier(p.columnName))
        .join(', ');
      colDefs.push(`  PRIMARY KEY (${pkCols})`);
    }
    const qualified = targetSchema
      ? `${this.wrapIdentifier(targetSchema)}.${this.wrapIdentifier(table)}`
      : this.wrapIdentifier(table);
    return `CREATE COLUMN TABLE ${qualified} (\n${colDefs.join(',\n')}\n);`;
  }

  async getViewCreateScript(view: string, schema?: string): Promise<string[]> {
    const targetSchema = schema || (await this.defaultSchema());
    const rows = await this.execCatalog(
      `SELECT DEFINITION FROM SYS.VIEWS WHERE SCHEMA_NAME = ? AND VIEW_NAME = ?`,
      [targetSchema, view],
      { maxLobBytes: Infinity }
    );
    const def = rows[0]?.DEFINITION;
    if (!def) return [];
    const qualified = targetSchema
      ? `${this.wrapIdentifier(targetSchema)}.${this.wrapIdentifier(view)}`
      : this.wrapIdentifier(view);
    const trimmed = String(def).trim();
    if (/^CREATE\s+/i.test(trimmed)) {
      return [trimmed];
    }
    return [`CREATE VIEW ${qualified} AS\n${trimmed};`];
  }

  async getRoutineCreateScript(routine: string, type: string, schema?: string): Promise<string[]> {
    const targetSchema = schema || (await this.defaultSchema());
    const isFunction = (type || '').toLowerCase() === 'function';
    const sql = isFunction
      ? `SELECT DEFINITION FROM SYS.FUNCTIONS WHERE SCHEMA_NAME = ? AND FUNCTION_NAME = ?`
      : `SELECT DEFINITION FROM SYS.PROCEDURES WHERE SCHEMA_NAME = ? AND PROCEDURE_NAME = ?`;
    const rows = await this.execCatalog(sql, [targetSchema, routine], { maxLobBytes: Infinity });
    const def = rows[0]?.DEFINITION;
    return def ? [String(def)] : [];
  }

  async selectTopSql(
    table: string,
    offset: number,
    limit: number,
    orderBy: OrderBy[],
    filters: string | TableFilter[],
    schema?: string,
    selects: string[] = ['*']
  ): Promise<string> {
    const targetSchema = schema || (await this.defaultSchema()) || undefined;
    const { query } = buildHanaSelectTopQuery(table, offset, limit, orderBy, filters, targetSchema, [], selects, false);
    return query;
  }

  async selectTop(
    table: string,
    offset: number,
    limit: number,
    orderBy: OrderBy[],
    filters: string | TableFilter[],
    schema?: string,
    selects: string[] = ['*']
  ): Promise<TableResult> {
    const targetSchema = schema || (await this.defaultSchema()) || undefined;
    const columns = Array.isArray(filters) && filters.length > 0
      ? await this.listTableColumns(table, targetSchema)
      : [];
    const { query, params } = buildHanaSelectTopQuery(
      table,
      offset,
      limit,
      orderBy,
      filters,
      targetSchema,
      columns,
      selects,
      false
    );
    const qr = await this.driverExecuteSingle(query, { params });
    const fields = this.parseQueryResultColumns(qr);
    await this.serializeQueryResult(qr, fields);
    const result = this.toRowObjects(qr);
    return { result, fields };
  }

  async selectTopStream(
    table: string,
    orderBy: OrderBy[],
    filters: string | TableFilter[],
    chunkSize: number,
    schema?: string
  ): Promise<StreamResults> {
    const targetSchema = schema || (await this.defaultSchema()) || undefined;
    const columns = await this.listTableColumns(table, targetSchema);
    const { query, params } = buildHanaSelectTopQuery(
      table,
      null,
      null,
      orderBy,
      filters,
      targetSchema,
      columns,
      ['*'],
      false
    );
    const totalRows = await this.getTableLength(table, targetSchema);
    return {
      columns,
      totalRows,
      cursor: new HanaCursor({
        pool: this.pool,
        query,
        params,
        chunkSize,
      }),
    };
  }

  async queryStream(query: string, chunkSize: number): Promise<StreamResults> {
    const statements = this.readOnlyCheck(query, {});
    const cleanSql = statements.length > 0
      ? stripHanaTrailingSemicolon(statements[0].text, statements[0])
      : stripHanaTrailingSemicolon(query);
    return {
      cursor: new HanaCursor({
        pool: this.pool,
        query: cleanSql,
        params: [],
        chunkSize,
      }),
    };
  }

  async query(queryText: string, tabId?: number, options: any = {}): Promise<CancelableQuery> {
    let canceling = false;
    let activeConn: PooledHanaConnection | null = null;
    const cancelable = createCancelablePromise(errors.CANCELED_BY_USER);
    const hasReserved = tabId != null && this.reservedConnections.has(tabId);

    return {
      execute: async () => {
        activeConn = hasReserved ? this.peekConnection(tabId) : await this.pool.acquire();
        try {
          const results = await Promise.race([
            cancelable.wait(),
            this.executeQuery(queryText, { ...options, connection: activeConn, tabId }),
          ]);
          return results || [];
        } catch (err: any) {
          // SQL error 139 = current operation canceled by request
          if (canceling || err?.code === 139) {
            throw errors.CANCELED_BY_USER;
          }
          throw err;
        } finally {
          cancelable.discard();
          if (!hasReserved && activeConn && !activeConn.destroyed) {
            this.pool?.release(activeConn);
          }
        }
      },
      cancel: async () => {
        canceling = true;
        if (activeConn && this.pool) {
          const { destroyed } = await this.pool.cancelConnection(activeConn);
          if (destroyed && hasReserved && tabId != null) {
            // HANA rolled back any open transaction on socket drop; drop the stale slot
            this.popConnection(tabId);
          }
        }
        cancelable.cancel();
      },
    };
  }

  async executeQuery(queryText: string, options: any = {}): Promise<NgQueryResult[]> {
    const results = await this.driverExecuteMultiple(queryText, options);
    const parsed: NgQueryResult[] = [];

    for (const r of results) {
      const bksFields = this.parseQueryResultColumns(r);
      await this.serializeQueryResult(r, bksFields);
      const fields: FieldDescriptor[] = r.columns.map((col, idx) => ({
        name: col.name,
        id: `c${idx}`,
        dataType: col.typeName,
      }));
      const fieldIds = fields.map((f) => f.id);
      parsed.push({
        command: r.info?.type,
        text: r.info?.text,
        rowCount: r.rows.length,
        affectedRows: r.affectedRows,
        fields,
        rows: r.rows.map((row) => _.zipObject(fieldIds, row)),
      });
    }

    return parsed;
  }

  protected async rawExecuteQuery(
    q: string,
    options: Record<string, any> = {}
  ): Promise<HanaDriverResult | HanaDriverResult[]> {
    if (!this.pool) {
      throw new Error('SAP HANA client is not connected');
    }

    const statements: IdentifyResult[] =
      Array.isArray(options.statements) && options.statements.length > 0
        ? options.statements
        : this.identifyCommands(q);

    const queriesToRun: Array<{ sql: string; info?: IdentifyResult }> =
      statements.length > 0
        ? statements
            .map((info) => ({ sql: stripHanaTrailingSemicolon(info.text, info), info }))
            .filter((item) => item.sql.length > 0)
        : [{ sql: stripHanaTrailingSemicolon(q) }].filter((item) => item.sql.length > 0);

    const runOn = async (conn: PooledHanaConnection): Promise<HanaDriverResult[]> => {
      const results: HanaDriverResult[] = [];
      for (const item of queriesToRun) {
        const res: HanaRawExecutionResult = await this.pool.executeOnConnection(
          conn,
          item.sql,
          options.params,
          { maxLobBytes: options.maxLobBytes }
        );
        results.push({
          columns: res.columns,
          rows: res.rows,
          affectedRows: res.affectedRows,
          arrayMode: true,
          info: item.info,
        });
      }
      return results;
    };

    let allResults: HanaDriverResult[];
    if (options.connection) {
      allResults = await runOn(options.connection);
    } else if (options.tabId != null && this.reservedConnections.has(options.tabId)) {
      allResults = await runOn(this.peekConnection(options.tabId));
    } else {
      allResults = await this.pool.withConnection(runOn);
    }

    return options.multiple ? allResults : allResults[0] || { columns: [], rows: [], affectedRows: 0, arrayMode: true };
  }

  // Manual transactions *******************************************************
  async reserveConnection(tabId: number): Promise<void> {
    this.throwIfHasConnection(tabId);
    const maxReserved = this.hanaConfig.maxReservedConnections || 2;
    if (this.reservedConnections.size >= maxReserved) {
      throw new Error(errorMessages.maxReservedConnections);
    }
    const conn = await this.pool.acquire();
    this.pushConnection(tabId, conn);
  }

  async releaseConnection(tabId: number): Promise<void> {
    const conn = this.popConnection(tabId);
    if (conn) {
      try {
        conn.client.setAutoCommit(true);
      } catch {
        // ignore
      }
      this.pool?.release(conn);
    }
  }

  async startTransaction(tabId: number): Promise<void> {
    const conn = this.peekConnection(tabId);
    conn.client.setAutoCommit(false);
  }

  async commitTransaction(tabId: number): Promise<void> {
    const conn = this.peekConnection(tabId);
    await new Promise<void>((resolve, reject) => {
      conn.client.commit((err: any) => (err ? reject(err) : resolve()));
    });
  }

  async rollbackTransaction(tabId: number): Promise<void> {
    const conn = this.peekConnection(tabId);
    await new Promise<void>((resolve, reject) => {
      conn.client.rollback((err: any) => (err ? reject(err) : resolve()));
    });
  }

  // Inline edits / DDL helpers ************************************************
  async executeApplyChanges(changes: TableChanges, tabId?: number): Promise<TableUpdateResult[]> {
    const insertQueries = buildInsertQueries(this.knex, changes.inserts || []);
    const updateQueries = buildUpdateQueries(this.knex, changes.updates || []);
    const deleteQueries = buildDeleteQueries(this.knex, changes.deletes || []);
    const selectQueries = changes.updates?.length
      ? buildSelectQueriesFromUpdates(this.knex, changes.updates)
      : [];

    const writeQueries = [...insertQueries, ...updateQueries, ...deleteQueries];
    const hasReserved = tabId != null && this.reservedConnections.has(tabId);

    const run = async (conn: PooledHanaConnection): Promise<TableUpdateResult[]> => {
      if (!hasReserved) {
        conn.client.setAutoCommit(false);
      }
      try {
        for (const sql of writeQueries) {
          await this.driverExecuteSingle(sql, { connection: conn, tabId });
        }
        const results: TableUpdateResult[] = [];
        for (const sql of selectQueries) {
          const qr = await this.driverExecuteSingle(sql, { connection: conn, tabId });
          const fields = this.parseQueryResultColumns(qr);
          await this.serializeQueryResult(qr, fields);
          const objs = this.toRowObjects(qr);
          if (objs[0]) results.push(objs[0]);
        }
        if (!hasReserved) {
          await new Promise<void>((resolve, reject) => {
            conn.client.commit((err: any) => (err ? reject(err) : resolve()));
          });
        }
        return results;
      } catch (err) {
        if (!hasReserved) {
          await new Promise<void>((resolve) => {
            try {
              conn.client.rollback(() => resolve());
            } catch {
              resolve();
            }
          });
        }
        throw err;
      } finally {
        if (!hasReserved) {
          try {
            conn.client.setAutoCommit(true);
          } catch {
            // ignore
          }
        }
      }
    };

    if (hasReserved) {
      return await run(this.peekConnection(tabId));
    }
    return await this.pool.withConnection(run);
  }

  protected createUpsertFunc = (
    { schema, name: tableName }: DatabaseEntity,
    data: Record<string, any>[],
    primaryKeys: string[]
  ): string => {
    const qualified = schema
      ? `${this.wrapIdentifier(schema)}.${this.wrapIdentifier(tableName)}`
      : this.wrapIdentifier(tableName);

    const formatVal = (val: any): string => {
      if (val === null || val === undefined) return 'NULL';
      if (typeof val === 'number' || typeof val === 'boolean') return String(val);
      if (Buffer.isBuffer(val)) return `HEXTOBIN('${val.toString('hex')}')`;
      if (val instanceof Date) return `'${val.toISOString()}'`;
      return D.escapeString(String(val), true);
    };

    if (!data.length) return '';

    const cols = Object.keys(data[0]);
    if (data.length === 1) {
      const colList = cols.map((c) => this.wrapIdentifier(c)).join(', ');
      const valList = cols.map((c) => formatVal(data[0][c])).join(', ');
      return `UPSERT ${qualified} (${colList}) VALUES (${valList}) WITH PRIMARY KEY;`;
    }

    const nonPkCols = cols.filter((c) => !primaryKeys.includes(c));
    const sourceRows = data
      .map((row, idx) => {
        const exprs = cols.map((c) =>
          idx === 0 ? `${formatVal(row[c])} AS ${this.wrapIdentifier(c)}` : formatVal(row[c])
        );
        return `SELECT ${exprs.join(', ')} FROM DUMMY`;
      })
      .join(' UNION ALL ');

    const onClause = primaryKeys
      .map((pk) => `target.${this.wrapIdentifier(pk)} = source.${this.wrapIdentifier(pk)}`)
      .join(' AND ');

    const insertCols = cols.map((c) => this.wrapIdentifier(c)).join(', ');
    const insertVals = cols.map((c) => `source.${this.wrapIdentifier(c)}`).join(', ');
    const updateClause = nonPkCols.length
      ? `WHEN MATCHED THEN UPDATE SET ${nonPkCols
          .map((c) => `target.${this.wrapIdentifier(c)} = source.${this.wrapIdentifier(c)}`)
          .join(', ')}`
      : '';

    return `MERGE INTO ${qualified} AS target USING (${sourceRows}) AS source ON (${onClause}) ${updateClause} WHEN NOT MATCHED THEN INSERT (${insertCols}) VALUES (${insertVals});`;
  };

  async setTableDescription(table: string, description: string, schema?: string): Promise<string> {
    const targetSchema = schema || (await this.defaultSchema());
    const qualified = targetSchema
      ? `${this.wrapIdentifier(targetSchema)}.${this.wrapIdentifier(table)}`
      : this.wrapIdentifier(table);
    const commentExpr = description ? D.escapeString(description, true) : 'NULL';
    await this.driverExecuteSingle(`COMMENT ON TABLE ${qualified} IS ${commentExpr}`);
    return description;
  }

  async setElementNameSql(
    elementName: string,
    newElementName: string,
    typeOfElement: DatabaseElement,
    schema?: string
  ): Promise<string> {
    if (typeOfElement !== DatabaseElement.TABLE) {
      throw new Error(`SAP HANA does not support renaming ${typeOfElement} directly.`);
    }
    const targetSchema = schema || (await this.defaultSchema());
    const fromName = targetSchema
      ? `${this.wrapIdentifier(targetSchema)}.${this.wrapIdentifier(elementName)}`
      : this.wrapIdentifier(elementName);
    // SAP HANA requires qualifying the destination table with the same schema,
    // otherwise the table is silently moved to CURRENT_SCHEMA.
    const toName = targetSchema
      ? `${this.wrapIdentifier(targetSchema)}.${this.wrapIdentifier(newElementName)}`
      : this.wrapIdentifier(newElementName);
    return `RENAME TABLE ${fromName} TO ${toName};`;
  }

  async dropElement(elementName: string, typeOfElement: DatabaseElement, schema?: string): Promise<void> {
    if (typeOfElement === DatabaseElement.SCHEMA) {
      await this.driverExecuteSingle(`DROP SCHEMA ${this.wrapIdentifier(elementName)} RESTRICT`);
      return;
    }
    const targetSchema = schema || (await this.defaultSchema());
    const qualified = targetSchema
      ? `${this.wrapIdentifier(targetSchema)}.${this.wrapIdentifier(elementName)}`
      : this.wrapIdentifier(elementName);
    await this.driverExecuteSingle(`DROP ${D.wrapLiteral(typeOfElement)} ${qualified}`);
  }

  async truncateElementSql(elementName: string, typeOfElement: DatabaseElement, schema?: string): Promise<string> {
    if (typeOfElement !== DatabaseElement.TABLE) {
      throw new Error(`Cannot truncate ${typeOfElement} in SAP HANA.`);
    }
    const targetSchema = schema || (await this.defaultSchema());
    const qualified = targetSchema
      ? `${this.wrapIdentifier(targetSchema)}.${this.wrapIdentifier(elementName)}`
      : this.wrapIdentifier(elementName);
    return `TRUNCATE TABLE ${qualified}`;
  }

  async truncateAllTables(schema?: string): Promise<void> {
    const targetSchema = schema || (await this.defaultSchema());
    const tables = await this.listTables({ schema: targetSchema });
    for (const t of tables) {
      await this.truncateElement(t.name, DatabaseElement.TABLE, t.schema);
    }
  }

  async duplicateTableSql(tableName: string, duplicateTableName: string, schema?: string): Promise<string> {
    const targetSchema = schema || (await this.defaultSchema());
    const src = targetSchema
      ? `${this.wrapIdentifier(targetSchema)}.${this.wrapIdentifier(tableName)}`
      : this.wrapIdentifier(tableName);
    const dst = targetSchema
      ? `${this.wrapIdentifier(targetSchema)}.${this.wrapIdentifier(duplicateTableName)}`
      : this.wrapIdentifier(duplicateTableName);
    return `CREATE TABLE ${dst} LIKE ${src} WITH DATA`;
  }

  async duplicateTable(tableName: string, duplicateTableName: string, schema?: string): Promise<void> {
    const sql = await this.duplicateTableSql(tableName, duplicateTableName, schema);
    await this.driverExecuteSingle(sql);
  }

  // Import hooks **************************************************************
  protected async runWithConnection<T>(child: (c: PooledHanaConnection) => Promise<T>): Promise<T> {
    return await this.pool.withConnection(child);
  }

  async importBeginCommand(_table: TableOrView, importOptions?: ImportFuncOptions): Promise<any> {
    const conn: PooledHanaConnection = importOptions?.executeOptions?.connection;
    if (conn) conn.client.setAutoCommit(false);
  }

  async importTruncateCommand(table: TableOrView, { executeOptions }: ImportFuncOptions): Promise<any> {
    const sql = await this.truncateElementSql(table.name, DatabaseElement.TABLE, table.schema);
    return await this.rawExecuteQuery(sql, executeOptions);
  }

  async importLineReadCommand(_table: TableOrView, sqlString: string | string[], { executeOptions }: ImportFuncOptions): Promise<any> {
    const statements = Array.isArray(sqlString) ? sqlString : [sqlString];
    for (const stmt of statements) {
      await this.rawExecuteQuery(stmt, executeOptions);
    }
  }

  async importCommitCommand(_table: TableOrView, importOptions?: ImportFuncOptions): Promise<any> {
    const conn: PooledHanaConnection = importOptions?.executeOptions?.connection;
    if (conn) {
      await new Promise<void>((resolve, reject) => conn.client.commit((err: any) => (err ? reject(err) : resolve())));
    }
  }

  async importRollbackCommand(_table: TableOrView, importOptions?: ImportFuncOptions): Promise<any> {
    const conn: PooledHanaConnection = importOptions?.executeOptions?.connection;
    if (conn) {
      await new Promise<void>((resolve) => conn.client.rollback(() => resolve()));
    }
  }

  async importFinalCommand(_table: TableOrView, importOptions?: ImportFuncOptions): Promise<any> {
    const conn: PooledHanaConnection = importOptions?.executeOptions?.connection;
    if (conn) {
      try {
        conn.client.setAutoCommit(true);
      } catch {
        // ignore
      }
    }
  }

  // Column & result type mapping **********************************************
  protected parseQueryResultColumns(qr: HanaDriverResult): BksField[] {
    return qr.columns.map((col) => {
      let bksType: BksFieldType = 'UNKNOWN';
      if (BINARY_TYPE_CODES.has(col.dataType)) {
        bksType = 'BINARY';
      } else if (col.dataType === HanaTypeCode.BOOLEAN) {
        bksType = 'BOOLEAN';
      } else if (
        col.dataType === HanaTypeCode.TINYINT ||
        col.dataType === HanaTypeCode.SMALLINT ||
        col.dataType === HanaTypeCode.INT ||
        col.dataType === HanaTypeCode.BIGINT
      ) {
        bksType = 'INTEGER';
      } else if (col.dataType === HanaTypeCode.REAL || col.dataType === HanaTypeCode.DOUBLE) {
        bksType = 'FLOAT';
      } else if (
        col.dataType === HanaTypeCode.DECIMAL ||
        col.dataType === HanaTypeCode.FIXED8 ||
        col.dataType === HanaTypeCode.FIXED12 ||
        col.dataType === HanaTypeCode.FIXED16
      ) {
        bksType = 'DECIMAL';
      } else if (
        col.dataType === HanaTypeCode.DATE ||
        col.dataType === HanaTypeCode.TIME ||
        col.dataType === HanaTypeCode.TIMESTAMP ||
        col.dataType === HanaTypeCode.DAYDATE ||
        col.dataType === HanaTypeCode.SECONDTIME ||
        col.dataType === HanaTypeCode.SECONDDATE ||
        col.dataType === HanaTypeCode.LONGDATE
      ) {
        bksType = 'DATETIME';
      } else if (col.dataType === HanaTypeCode.REAL_VECTOR) {
        bksType = 'ARRAY';
      }
      return { name: col.name, bksType };
    });
  }

  protected parseTableColumn(column: { COLUMN_NAME: string; DATA_TYPE_NAME?: string }): BksField {
    const upper = (column.DATA_TYPE_NAME || '').toUpperCase();
    let bksType: BksFieldType = 'UNKNOWN';
    if (BINARY_DATA_TYPES.has(upper)) {
      bksType = 'BINARY';
    } else if (upper === 'BOOLEAN') {
      bksType = 'BOOLEAN';
    } else if (['TINYINT', 'SMALLINT', 'INTEGER', 'BIGINT'].includes(upper)) {
      bksType = 'INTEGER';
    } else if (['REAL', 'DOUBLE', 'FLOAT'].includes(upper)) {
      bksType = 'FLOAT';
    } else if (['DECIMAL', 'SMALLDECIMAL'].includes(upper)) {
      bksType = 'DECIMAL';
    } else if (['DATE', 'TIME', 'TIMESTAMP', 'SECONDDATE'].includes(upper)) {
      bksType = 'DATETIME';
    } else if (upper === 'REAL_VECTOR') {
      bksType = 'ARRAY';
    }
    return { name: column.COLUMN_NAME, bksType };
  }
}
