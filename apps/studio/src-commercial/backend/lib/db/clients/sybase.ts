import knexlib from 'knex';
import _ from 'lodash';
import { ServerError, type ColumnMetadata, type PooledConnection, type QueryResult as AseQueryResult } from 'sybase-ase-node';
import { IDbConnectionServer } from '@/lib/db/backendTypes';
import { BasicDatabaseClient, ExecutionContext, QueryLogOptions } from '@/lib/db/clients/BasicDatabaseClient';
import {
  BksField,
  CancelableQuery,
  DatabaseFilterOptions,
  ExtendedTableColumn,
  FilterOptions,
  IncludedFilterTypes,
  NgQueryResult,
  OrderBy,
  PrimaryKeyColumn,
  Routine,
  SchemaFilterOptions,
  StreamResults,
  SupportedFeatures,
  TableChanges,
  TableColumn,
  TableDelete,
  TableFilter,
  TableIndex,
  TableInsert,
  TableOrView,
  TableProperties,
  TableResult,
  TableTrigger,
  TableUpdate,
} from '@/lib/db/models';
import { DatabaseElement, IDbConnectionDatabase } from '@/lib/db/types';
import { GenericBinaryTranscoder } from '@/lib/db/serialization/transcoders';
import { ForeignKeyRow, TableKey } from '@/shared/lib/dialects/models';
import { SybaseData } from '@/shared/lib/dialects/sybase';
import { SybaseChangeBuilder } from '@/shared/lib/sql/change_builder/SybaseChangeBuilder';
import { joinFilters } from '@/common/utils';
import rawLog from '@bksLogger';
import { SybaseConnector } from './sybase/SybaseConnector';
import { SybaseCursor } from './sybase/SybaseCursor';
import { splitBatches } from './sybase/batches';

const log = rawLog.scope('sybase');
const D = SybaseData;

// Used only by the base class for small helpers (filtered counts); the
// client writes its own SQL everywhere else, because knex's mssql dialect
// emits `;`, OFFSET/FETCH and OUTPUT, none of which ASE has.
const knex = knexlib({ client: 'mssql' });

const sybaseContext = {
  getExecutionContext(): ExecutionContext {
    return null;
  },
  logQuery(_query: string, _options: QueryLogOptions, _context: ExecutionContext): Promise<number | string> {
    return null;
  },
};

type SybaseResult = {
  columns: { name: string; type?: string }[];
  rows: any[];
  arrayMode: boolean;
  resultSets: AseQueryResult<any>['resultSets'];
  rowCounts: number[];
};

const NUMERIC_TYPES = new Set([
  'int', 'integer', 'bigint', 'smallint', 'tinyint',
  'unsigned int', 'unsigned bigint', 'unsigned smallint', 'unsigned tinyint',
  'numeric', 'decimal', 'float', 'real', 'double precision', 'money', 'smallmoney',
  'bit', 'intn', 'floatn', 'moneyn', 'numericn', 'decimaln', 'uintn',
]);
const BINARY_TYPES = new Set(['binary', 'varbinary', 'image', 'timestamp', 'longbinary']);
const NUMBER_TEXT = /^\s*[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?\s*$/;
const HEX_TEXT = /^0x[0-9a-f]*$/i;

function baseType(dataType?: string): string {
  return (dataType || '').toLowerCase().replace(/\(.*$/, '').trim();
}

/** A SQL literal for `value`, typed by the column it goes to. */
export function sybaseLiteral(value: unknown, dataType?: string): string {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'boolean') return value ? '1' : '0';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'NULL';
  if (typeof value === 'bigint') return value.toString();
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
    return `0x${Buffer.from(value).toString('hex')}`;
  }
  if (value instanceof Date) {
    return `'${value.toISOString().replace('T', ' ').replace('Z', '')}'`;
  }

  const text = String(value);
  const type = baseType(dataType);
  if (type === 'bit' && /^(true|false)$/i.test(text.trim())) {
    return text.trim().toLowerCase() === 'true' ? '1' : '0';
  }
  // ASE won't convert a string to a number by itself (error 257)
  if (NUMERIC_TYPES.has(type) && NUMBER_TEXT.test(text)) return text.trim();
  if (BINARY_TYPES.has(type) && HEX_TEXT.test(text)) return text;
  return `'${text.replace(/'/g, "''")}'`;
}

function toTransportValue(value: unknown) {
  return Buffer.isBuffer(value) ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength) : value;
}

function formatVersion(version: string): string {
  // "Adaptive Server Enterprise/16.0 SP03 PL02/EBF 27415 SMP/..."
  const parts = (version || '').split('/');
  return parts.length > 1 ? `ASE ${parts[1]}` : version;
}

export class SybaseClient extends BasicDatabaseClient<SybaseResult> {
  connector: SybaseConnector = new SybaseConnector({ server: this.server, database: this.database });
  transcoders = [GenericBinaryTranscoder];
  version: string;
  /** The session's user in the database: owner of the tables it creates. */
  userName = 'dbo';
  /** Whether the server has `rows limit n offset m` (ASE 16.0 SP02 PL05+). */
  supportsRowsLimit = false;

  constructor(server: IDbConnectionServer, database: IDbConnectionDatabase) {
    super(knex, sybaseContext, server, database);
    this.dialect = 'mssql';
    this.readOnlyMode = server?.config?.readOnlyMode || false;
  }

  async connect(signal?: AbortSignal): Promise<void> {
    await super.connect(signal);

    const { rows } = await this.driverExecuteSingle('select @@version as version, user_name() as user_name');
    this.version = rows[0]?.version;
    this.userName = rows[0]?.user_name || 'dbo';
    this.supportsRowsLimit = await this.detectRowsLimit();
    log.info(`connected to ${formatVersion(this.version)}, rows limit: ${this.supportsRowsLimit}`);
  }

  private async detectRowsLimit(): Promise<boolean> {
    try {
      await this.driverExecuteSingle('select id from sysobjects where 1 = 0 order by id rows limit 1 offset 0');
      return true;
    } catch (err) {
      if (err instanceof ServerError) return false;
      throw err;
    }
  }

  getBuilder(table: string, schema?: string) {
    return new SybaseChangeBuilder(table, schema);
  }

  async supportedFeatures(): Promise<SupportedFeatures> {
    return {
      customRoutines: true,
      comments: false,
      properties: true,
      partitions: false,
      editPartitions: false,
      backups: false,
      backDirFormat: false,
      restore: false,
      indexNullsNotDistinct: false,
      transactions: false,
      filterTypes: ['standard' as IncludedFilterTypes],
    };
  }

  async versionString(): Promise<string> {
    return formatVersion(this.version);
  }

  // ASE resolves an unqualified name to the user's own object, then dbo's
  async defaultSchema(): Promise<string> {
    return this.userName;
  }

  wrapIdentifier(value: string): string {
    return D.wrapIdentifier(value);
  }

  private qualified(table: string, schema?: string) {
    return schema ? `${this.wrapIdentifier(schema)}.${this.wrapIdentifier(table)}` : this.wrapIdentifier(table);
  }

  private str(value: string) {
    return `'${String(value).replace(/'/g, "''")}'`;
  }

  /** Conditions on the owner (schema) of objects aliased `o`. */
  private ownerFilter(filter?: FilterOptions): string {
    if (!filter) return '';
    const owner = 'user_name(o.uid)';
    if (filter.schema) return `and ${owner} = ${this.str(filter.schema)}`;
    const parts = [];
    if (filter.only?.length) parts.push(`and ${owner} in (${filter.only.map((s) => this.str(s)).join(', ')})`);
    if (filter.ignore?.length) parts.push(`and ${owner} not in (${filter.ignore.map((s) => this.str(s)).join(', ')})`);
    return parts.join(' ');
  }

  private objectFilter(table: string, schema?: string) {
    const parts = [`o.name = ${this.str(table)}`];
    if (schema) parts.push(`o.uid = user_id(${this.str(schema)})`);
    return parts.join(' and ');
  }

  // Catalog ******************************************************************

  async listDatabases(_filter?: DatabaseFilterOptions): Promise<string[]> {
    const { rows } = await this.driverExecuteSingle('select name from master..sysdatabases order by name');
    return rows.map((r) => r.name);
  }

  async listSchemas(_filter?: SchemaFilterOptions): Promise<string[]> {
    const sql = `
      select distinct user_name(o.uid) as name from sysobjects o where o.type in ('U', 'V', 'P', 'SF')
      union
      select 'dbo'
      union
      select user_name()
      order by 1
    `;
    const { rows } = await this.driverExecuteSingle(sql);
    return rows.map((r) => r.name);
  }

  private async listObjects(types: string, entityType: 'table' | 'view', filter?: FilterOptions): Promise<TableOrView[]> {
    const sql = `
      select user_name(o.uid) as table_schema, o.name as table_name
      from sysobjects o
      where o.type in (${types}) ${this.ownerFilter(filter)}
      order by 1, 2
    `;
    const { rows } = await this.driverExecuteSingle(sql);
    return rows.map((r) => ({ schema: r.table_schema, name: r.table_name, entityType }));
  }

  async listTables(filter?: FilterOptions): Promise<TableOrView[]> {
    return this.listObjects("'U'", 'table', filter);
  }

  async listViews(filter?: FilterOptions): Promise<TableOrView[]> {
    return this.listObjects("'V'", 'view', filter);
  }

  async listMaterializedViews(_filter?: FilterOptions): Promise<TableOrView[]> {
    return [];
  }

  async listMaterializedViewColumns(_table: string, _schema?: string): Promise<TableColumn[]> {
    return [];
  }

  async listRoutines(filter?: FilterOptions): Promise<Routine[]> {
    const sql = `
      select o.id, user_name(o.uid) as routine_schema, o.name, o.type
      from sysobjects o
      where o.type in ('P', 'SF') ${this.ownerFilter(filter)}
      order by 2, 3
    `;
    const params = `
      select c.id, c.name, t.name as type_name, c.length
      from syscolumns c
      join sysobjects o on o.id = c.id
      join systypes t on t.usertype = c.usertype
      where o.type in ('P', 'SF') and c.name like '@%' ${this.ownerFilter(filter)}
      order by c.id, c.colid
    `;
    const [{ rows }, { rows: paramRows }] = [
      await this.driverExecuteSingle(sql),
      await this.driverExecuteSingle(params),
    ];
    const byId = _.groupBy(paramRows, 'id');
    return rows.map((r) => ({
      id: String(r.id),
      schema: r.routine_schema,
      name: r.name,
      type: r.type.trim() === 'SF' ? 'function' : 'procedure',
      returnType: '',
      entityType: 'routine',
      routineParams: (byId[r.id] || []).map((p) => ({ name: p.name, type: p.type_name, length: p.length })),
    }));
  }

  async listTableColumns(table?: string, schema?: string): Promise<ExtendedTableColumn[]> {
    const filters = [];
    if (table) filters.push(`and o.name = ${this.str(table)}`);
    if (schema) filters.push(`and o.uid = user_id(${this.str(schema)})`);
    const sql = `
      select
        user_name(o.uid) as table_schema,
        o.name as table_name,
        c.name as column_name,
        c.colid as ordinal_position,
        t.name as type_name,
        case
          when t.name in ('nchar', 'nvarchar') then c.length / @@ncharsize
          when t.name in ('unichar', 'univarchar') then c.length / @@unicharsize
          else c.length
        end as char_length,
        c.prec,
        c.scale,
        case when (c.status & 8) = 8 then 1 else 0 end as is_nullable,
        case when (c.status & 128) = 128 then 1 else 0 end as is_identity,
        case when c.computedcol is not null then 1 else 0 end as is_computed,
        c.cdefault as default_id
      from syscolumns c
      join sysobjects o on o.id = c.id
      join systypes t on t.usertype = c.usertype
      where o.type in ('U', 'V') ${filters.join(' ')}
      order by 1, 2, c.colid
    `;
    const { rows } = await this.driverExecuteSingle(sql);
    const defaults = table ? await this.columnDefaults(table, schema) : {};

    return rows.map((row) => {
      const dataType = this.formatType(row);
      return {
        schemaName: row.table_schema,
        tableName: row.table_name,
        columnName: row.column_name,
        dataType,
        ordinalPosition: Number(row.ordinal_position),
        nullable: row.is_nullable === 1,
        hasDefault: row.default_id !== 0 && !_.isNil(row.default_id),
        defaultValue: defaults[row.column_name] ?? null,
        generated: row.is_computed === 1,
        extra: row.is_identity === 1 ? 'identity' : undefined,
        bksField: this.parseTableColumn({ column_name: row.column_name, data_type: dataType }),
      };
    });
  }

  private formatType(row: any): string {
    const type: string = row.type_name;
    if (['char', 'varchar', 'nchar', 'nvarchar', 'unichar', 'univarchar', 'binary', 'varbinary'].includes(type)) {
      return `${type}(${row.char_length})`;
    }
    if (['numeric', 'decimal'].includes(type) && !_.isNil(row.prec)) {
      return `${type}(${row.prec},${row.scale ?? 0})`;
    }
    return type;
  }

  private async columnDefaults(table: string, schema?: string): Promise<Record<string, string>> {
    const sql = `
      select c.name as column_name, m.text
      from syscolumns c
      join sysobjects o on o.id = c.id
      join syscomments m on m.id = c.cdefault
      where ${this.objectFilter(table, schema)} and c.cdefault != 0
      order by c.colid, m.colid2, m.colid
    `;
    try {
      const { rows } = await this.driverExecuteSingle(sql);
      const result: Record<string, string> = {};
      for (const r of rows) result[r.column_name] = (result[r.column_name] ?? '') + r.text;
      // "DEFAULT 'x'" for a column default; bound defaults read "create default d as 'x'"
      return _.mapValues(result, (text) => text.trim().replace(/^(create\s+default\s+\S+\s+as|default)\s+/i, '').trim());
    } catch (err) {
      log.warn('could not read column defaults', err);
      return {};
    }
  }

  protected parseTableColumn(column: { column_name: string, data_type: string }): BksField {
    return {
      name: column.column_name,
      bksType: BINARY_TYPES.has(baseType(column.data_type)) ? 'BINARY' : 'UNKNOWN',
    };
  }

  private parseResultColumns(columns: readonly ColumnMetadata[]): BksField[] {
    return columns.map((c) => ({
      name: c.name,
      bksType: BINARY_TYPES.has(baseType(c.type)) ? 'BINARY' : 'UNKNOWN',
    }));
  }

  /** Index rows, one per key column, of a table's indexes (`indid` 1-254). */
  private async indexColumns(table: string, schema?: string) {
    const sql = `
      select
        i.name as index_name,
        i.indid,
        i.status,
        i.status2,
        n.number as seq,
        index_col(o.name, i.indid, n.number, o.uid) as column_name,
        index_colorder(o.name, i.indid, n.number, o.uid) as col_order
      from sysindexes i
      join sysobjects o on o.id = i.id
      join master..spt_values n on n.type = 'P' and n.number between 1 and i.keycnt
      where ${this.objectFilter(table, schema)}
        and i.indid between 1 and 254
        and index_col(o.name, i.indid, n.number, o.uid) is not null
      order by i.indid, n.number
    `;
    const { rows } = await this.driverExecuteSingle(sql);
    return rows;
  }

  async listTableIndexes(table: string, schema?: string): Promise<TableIndex[]> {
    const rows = await this.indexColumns(table, schema);
    return _.map(_.groupBy(rows, 'indid'), (cols) => {
      const first = cols[0];
      return {
        id: String(first.indid),
        name: first.index_name,
        table,
        schema,
        unique: (first.status & 2) === 2,
        primary: (first.status & 2048) === 2048,
        columns: cols.map((c) => ({ name: c.column_name, order: c.col_order === 'DESC' ? 'DESC' : 'ASC' })),
      };
    });
  }

  async getPrimaryKeys(table: string, schema?: string): Promise<PrimaryKeyColumn[]> {
    const rows = await this.indexColumns(table, schema);
    // A primary key constraint; failing that, the first unique index, so
    // tables made with `create unique index` (common in ASE) can be edited.
    const pk = rows.filter((r) => (r.status & 2048) === 2048);
    const unique = rows.filter((r) => (r.status & 2) === 2);
    const chosen = pk.length ? pk : unique.filter((r) => r.indid === unique[0]?.indid);
    return chosen.map((r) => ({ columnName: r.column_name, position: Number(r.seq) }));
  }

  async getPrimaryKey(table: string, schema?: string): Promise<string | null> {
    const keys = await this.getPrimaryKeys(table, schema);
    return keys.length === 1 ? keys[0].columnName : null;
  }

  /** Foreign keys in `sysreferences`, one row per column. */
  private async foreignKeys(where: string): Promise<ForeignKeyRow[]> {
    const keys = _.range(1, 17);
    const sql = `
      select
        object_name(r.constrid) as constraint_name,
        user_name(fo.uid) as from_schema, fo.name as from_table,
        user_name(po.uid) as to_schema, po.name as to_table,
        r.keycnt,
        ${keys.map((k) => `col_name(r.tableid, r.fokey${k}) as fk${k}, col_name(r.reftabid, r.refkey${k}) as pk${k}`).join(',\n        ')}
      from sysreferences r
      join sysobjects fo on fo.id = r.tableid
      join sysobjects po on po.id = r.reftabid
      where r.pmrydbname is null and ${where}
      order by 1
    `;
    const { rows } = await this.driverExecuteSingle(sql);
    return rows.flatMap((r) => _.range(1, Number(r.keycnt) + 1).map((k) => ({
      constraintName: r.constraint_name,
      fromSchema: r.from_schema,
      fromTable: r.from_table,
      fromColumn: r[`fk${k}`],
      toSchema: r.to_schema,
      toTable: r.to_table,
      toColumn: r[`pk${k}`],
      ordinalPosition: k,
      onUpdate: 'NO ACTION',
      onDelete: 'NO ACTION',
    })));
  }

  private keyFilter(alias: string, table: string, schema?: string) {
    const parts = [`${alias}.name = ${this.str(table)}`];
    if (schema) parts.push(`${alias}.uid = user_id(${this.str(schema)})`);
    return parts.join(' and ');
  }

  protected parseForeignKeyRow(row: any): ForeignKeyRow {
    return row;
  }

  async getOutgoingKeys(table: string, schema?: string): Promise<TableKey[]> {
    return this.parseForeignKeys(await this.foreignKeys(this.keyFilter('fo', table, schema)));
  }

  async getIncomingKeys(table: string, schema?: string): Promise<TableKey[]> {
    return this.parseForeignKeys(await this.foreignKeys(this.keyFilter('po', table, schema)));
  }

  async getTableReferences(table: string, schema?: string): Promise<string[]> {
    const keys = await this.getOutgoingKeys(table, schema);
    return _.uniq(keys.map((k) => k.toTable));
  }

  async listTableTriggers(table: string, schema?: string): Promise<TableTrigger[]> {
    const sql = `
      select tr.name, tr.id, o.instrig, o.updtrig, o.deltrig
      from sysobjects tr
      join sysobjects o on o.id = tr.deltrig
      where tr.type = 'TR' and ${this.objectFilter(table, schema)}
      order by tr.name
    `;
    const { rows } = await this.driverExecuteSingle(sql);
    return rows.map((r) => ({
      name: r.name,
      timing: 'AFTER',
      manipulation: [
        r.instrig === r.id ? 'INSERT' : null,
        r.updtrig === r.id ? 'UPDATE' : null,
        r.deltrig === r.id ? 'DELETE' : null,
      ].filter(Boolean).join(', '),
      action: null,
      condition: null,
      table,
      schema,
    }));
  }

  async getTableProperties(table: string, schema?: string): Promise<TableProperties> {
    const [indexes, relations, triggers] = [
      await this.listTableIndexes(table, schema),
      await this.getTableKeys(table, schema),
      await this.listTableTriggers(table, schema),
    ];
    let size: number | undefined;
    try {
      const { rows } = await this.driverExecuteSingle(`
        select convert(bigint, reserved_pages(db_id(), o.id)) * @@maxpagesize as size
        from sysobjects o where ${this.objectFilter(table, schema)}
      `);
      size = rows[0] ? Number(rows[0].size) : undefined;
    } catch (err) {
      log.warn('could not read table size', err);
    }
    return { size, indexes, relations, triggers };
  }

  private async objectText(name: string, schema?: string): Promise<string> {
    const sql = `
      select m.text
      from syscomments m
      join sysobjects o on o.id = m.id
      where ${this.objectFilter(name, schema)}
      order by m.colid2, m.colid
    `;
    const { rows } = await this.driverExecuteSingle(sql);
    return rows.map((r) => r.text).join('');
  }

  async getViewCreateScript(view: string, schema?: string): Promise<string[]> {
    return [await this.objectText(view, schema)];
  }

  async getRoutineCreateScript(routine: string, _type: string, schema?: string): Promise<string[]> {
    return [await this.objectText(routine, schema)];
  }

  async getTableCreateScript(table: string, schema?: string): Promise<string> {
    const columns = await this.listTableColumns(table, schema);
    const pk = await this.getPrimaryKeys(table, schema);
    const lines = columns.map((c) => [
      `  ${this.wrapIdentifier(c.columnName)} ${c.dataType}`,
      c.extra === 'identity' ? 'identity' : null,
      c.defaultValue ? `default ${c.defaultValue}` : null,
      c.nullable ? 'null' : 'not null',
    ].filter(Boolean).join(' '));
    if (pk.length) {
      lines.push(`  primary key (${pk.map((k) => this.wrapIdentifier(k.columnName)).join(', ')})`);
    }
    return `create table ${this.qualified(table, schema)} (\n${lines.join(',\n')}\n)`;
  }

  async getQuerySelectTop(table: string, limit: number, schema?: string): Promise<string> {
    return `select top ${Number(limit)} * from ${this.qualified(table, schema)}`;
  }

  // Table data ***************************************************************

  async getTableLength(table: string, schema?: string): Promise<number> {
    const { rows } = await this.driverExecuteSingle(`select count(*) as total from ${this.qualified(table, schema)}`);
    return Number(rows[0]?.total ?? 0);
  }

  private orderByString(orderBy: OrderBy[]) {
    if (!orderBy?.length) return '';
    return 'order by ' + orderBy.map((item: any) => _.isObject(item)
      ? `${this.wrapIdentifier((item as any).field)} ${(item as any).dir.toUpperCase() === 'DESC' ? 'desc' : 'asc'}`
      : this.wrapIdentifier(item)).join(', ');
  }

  private filterString(filters: string | TableFilter[], columns: ExtendedTableColumn[]) {
    if (_.isString(filters)) return filters.trim() ? `where ${filters}` : '';
    if (!filters?.length) return '';
    const typeOf = (field: string) => columns.find((c) => c.columnName === field)?.dataType;
    const conditions = filters.map((item) => {
      const field = this.wrapIdentifier(item.field);
      const op = item.type.toUpperCase();
      if (op === 'IS' || op === 'IS NOT') return `${field} ${op} NULL`;
      if (op === 'IN' || op === 'NOT IN') {
        const values = _.isArray(item.value) ? item.value : String(item.value).split(',').map((v) => v.trim());
        return `${field} ${op} (${values.map((v) => sybaseLiteral(v, typeOf(item.field))).join(', ')})`;
      }
      const literal = op.includes('LIKE') ? this.str(String(item.value)) : sybaseLiteral(item.value, typeOf(item.field));
      return `${field} ${op} ${literal}`;
    });
    return `where ${joinFilters(conditions, filters)}`;
  }

  private async buildSelect(
    table: string, offset: number | null, limit: number | null, orderBy: OrderBy[],
    filters: string | TableFilter[], schema?: string, selects?: string[],
  ) {
    const columns = _.isString(filters) ? [] : await this.listTableColumns(table, schema);
    const selectList = selects?.length ? selects.map((s) => this.wrapIdentifier(s)).join(', ') : '*';
    const paged = _.isNumber(offset) && _.isNumber(limit);
    // `top` takes only a literal number, and can't skip rows: fetch up to the
    // end of the page and drop the rows before it (selectTop does).
    const top = paged && !this.supportsRowsLimit ? `top ${Number(offset) + Number(limit)} ` : '';
    const rowsLimit = paged && this.supportsRowsLimit ? `rows limit ${Number(limit)} offset ${Number(offset)}` : '';
    return [
      `select ${top}${selectList} from ${this.qualified(table, schema)}`,
      this.filterString(filters, columns),
      this.orderByString(orderBy),
      rowsLimit,
    ].filter(Boolean).join('\n');
  }

  async selectTopSql(table: string, offset: number, limit: number, orderBy: OrderBy[], filters: string | TableFilter[], schema?: string, selects?: string[]): Promise<string> {
    return this.buildSelect(table, offset, limit, orderBy, filters, schema, selects);
  }

  async selectTop(table: string, offset: number, limit: number, orderBy: OrderBy[], filters: string | TableFilter[], schema?: string, selects?: string[]): Promise<TableResult> {
    const sql = await this.selectTopSql(table, offset, limit, orderBy, filters, schema, selects);
    const result = await this.driverExecuteSingle(sql);
    const set = result.resultSets[0];
    let rows = set?.rows ?? [];
    if (!this.supportsRowsLimit && _.isNumber(offset) && offset > 0) rows = rows.slice(offset);
    const fields = this.parseResultColumns(set?.columns ?? []);
    return { result: rows.map((r) => _.mapValues(r, toTransportValue)), fields };
  }

  async selectTopStream(table: string, orderBy: OrderBy[], filters: string | TableFilter[], chunkSize: number, schema?: string): Promise<StreamResults> {
    const sql = await this.buildSelect(table, null, null, orderBy, filters, schema);
    const columns = await this.listTableColumns(table, schema);
    const totalRows = await this.getTableLength(table, schema);
    const conn = await this.connector.getRawConnection();
    return { totalRows, columns, cursor: new SybaseCursor(conn, sql, chunkSize) };
  }

  async queryStream(query: string, chunkSize: number): Promise<StreamResults> {
    const conn = await this.connector.getRawConnection();
    return { cursor: new SybaseCursor(conn, splitBatches(query).join('\n'), chunkSize) };
  }

  // Editing ******************************************************************

  private insertSql(insert: TableInsert, columns: ExtendedTableColumn[]): string[] {
    const typeOf = (name: string) => columns.find((c) => c.columnName === name)?.dataType;
    // ASE has no multi-row VALUES: one statement per row
    return insert.data.map((row) => {
      const names = Object.keys(row);
      return `insert into ${this.qualified(insert.table, insert.schema)} (${names.map((n) => this.wrapIdentifier(n)).join(', ')}) values (${names.map((n) => sybaseLiteral(row[n], typeOf(n))).join(', ')})`;
    });
  }

  private whereKeys(keys: { column: string, value: any }[], columns: ExtendedTableColumn[]) {
    const typeOf = (name: string) => columns.find((c) => c.columnName === name)?.dataType;
    return keys.map(({ column, value }) => _.isNil(value)
      ? `${this.wrapIdentifier(column)} is null`
      : `${this.wrapIdentifier(column)} = ${sybaseLiteral(value, typeOf(column))}`).join(' and ');
  }

  private updateSql(update: TableUpdate, columns: ExtendedTableColumn[]): string {
    const type = columns.find((c) => c.columnName === update.column)?.dataType;
    return `update ${this.qualified(update.table, update.schema)} set ${this.wrapIdentifier(update.column)} = ${sybaseLiteral(update.value, type)} where ${this.whereKeys(update.primaryKeys, columns)}`;
  }

  private deleteSql(del: TableDelete, columns: ExtendedTableColumn[]): string {
    return `delete from ${this.qualified(del.table, del.schema)} where ${this.whereKeys(del.primaryKeys, columns)}`;
  }

  private async changeStatements(changes: TableChanges) {
    const cache = new Map<string, ExtendedTableColumn[]>();
    const columnsFor = async (table: string, schema?: string) => {
      const key = `${schema ?? ''}.${table}`;
      if (!cache.has(key)) cache.set(key, await this.listTableColumns(table, schema));
      return cache.get(key);
    };
    const statements: string[] = [];
    for (const insert of changes.inserts ?? []) {
      statements.push(...this.insertSql(insert, await columnsFor(insert.table, insert.schema)));
    }
    for (const update of changes.updates ?? []) {
      statements.push(this.updateSql(update, await columnsFor(update.table, update.schema)));
    }
    for (const del of changes.deletes ?? []) {
      statements.push(this.deleteSql(del, await columnsFor(del.table, del.schema)));
    }
    return { statements, columnsFor };
  }

  async applyChangesSql(changes: TableChanges): Promise<string> {
    const { statements } = await this.changeStatements(changes);
    return statements.join('\n');
  }

  async executeApplyChanges(changes: TableChanges): Promise<any[]> {
    const { statements, columnsFor } = await this.changeStatements(changes);
    if (this.readOnlyMode && statements.length) throw new Error('Write action(s) not allowed in Read-Only Mode.');

    return await this.connector.withConnection(async (conn) => {
      await conn.transaction(async (tx) => {
        for (const sql of statements) {
          log.debug('applying', sql);
          await tx.query(sql);
        }
      });

      // Read the updated rows back, so the grid shows what the server stored
      const results = [];
      for (const update of changes.updates ?? []) {
        const columns = await columnsFor(update.table, update.schema);
        const { rows } = await conn.query(`select * from ${this.qualified(update.table, update.schema)} where ${this.whereKeys(update.primaryKeys, columns)}`);
        if (rows[0]) results.push(_.mapValues(rows[0], toTransportValue));
      }
      return results;
    });
  }

  async setTableDescription(_table: string, _description: string, _schema?: string): Promise<string> {
    throw new Error('Table descriptions are not supported for Sybase ASE');
  }

  async setElementNameSql(_elementName: string, _newElementName: string, _typeOfElement: DatabaseElement, _schema?: string): Promise<string> {
    return '';
  }

  async dropElement(elementName: string, typeOfElement: DatabaseElement, schema?: string): Promise<void> {
    const kinds: Partial<Record<DatabaseElement, string>> = {
      [DatabaseElement.TABLE]: 'table',
      [DatabaseElement.VIEW]: 'view',
    };
    const kind = kinds[typeOfElement];
    if (!kind) throw new Error(`Cannot drop ${typeOfElement} in Sybase ASE`);
    await this.driverExecuteSingle(`drop ${kind} ${this.qualified(elementName, schema)}`);
  }

  async truncateElementSql(elementName: string, typeOfElement: DatabaseElement, schema?: string): Promise<string> {
    if (typeOfElement !== DatabaseElement.TABLE) return '';
    return `truncate table ${this.qualified(elementName, schema)}`;
  }

  async truncateAllTables(schema?: string): Promise<void> {
    const tables = await this.listTables({ schema: schema ?? this.userName });
    for (const t of tables) {
      await this.driverExecuteSingle(`truncate table ${this.qualified(t.name, t.schema)}`);
    }
  }

  async duplicateTable(_tableName: string, _duplicateTableName: string, _schema?: string): Promise<void> {
    throw new Error('Duplicating tables is not supported for Sybase ASE');
  }

  async duplicateTableSql(_tableName: string, _duplicateTableName: string, _schema?: string): Promise<string> {
    return '';
  }

  async listCharsets(): Promise<string[]> {
    return [];
  }

  async getDefaultCharset(): Promise<string> {
    return null;
  }

  async listCollations(_charset: string): Promise<string[]> {
    return [];
  }

  async createDatabase(_databaseName: string, _charset: string, _collation: string): Promise<string> {
    throw new Error('Creating databases is not supported for Sybase ASE');
  }

  async createDatabaseSQL(): Promise<string> {
    return '';
  }

  // Queries ******************************************************************

  async query(queryText: string, _tabId?: number): Promise<CancelableQuery> {
    const controller = new AbortController();
    return {
      execute: async (): Promise<NgQueryResult[]> => {
        try {
          return await this.executeQuery(queryText, { signal: controller.signal });
        } catch (err) {
          if (controller.signal.aborted) err.sqlectronError = 'CANCELED_BY_USER';
          throw err;
        }
      },
      cancel: async () => {
        controller.abort();
      },
    };
  }

  async executeQuery(queryText: string, options: any = {}): Promise<NgQueryResult[]> {
    const batches = splitBatches(queryText);
    return await this.connector.withConnection(async (connection) => {
      const results: NgQueryResult[] = [];
      for (const batch of batches) {
        const command = this.identifyCommands(batch)[0];
        const raw = await this.driverExecuteSingle(batch, { ...options, connection, arrayMode: true });
        results.push(...this.toNgResults(raw, batch, command?.type));
      }
      return results;
    });
  }

  private toNgResults(raw: SybaseResult, text: string, command?: string): NgQueryResult[] {
    if (!raw.resultSets.length) {
      return [{
        command: command || 'UNKNOWN',
        text,
        rows: [],
        fields: [],
        rowCount: 0,
        affectedRows: _.sum(raw.rowCounts),
      }];
    }
    return raw.resultSets.map((set) => {
      const fields = set.columns.map((c, idx) => ({ id: `c${idx}`, name: c.name || `(no column name)` }));
      const ids = fields.map((f) => f.id);
      return {
        command: command || 'SELECT',
        text,
        fields,
        rows: (set.rows as unknown[][]).map((r) => _.zipObject(ids, r.map(toTransportValue))),
        rowCount: set.rows.length,
        affectedRows: 0,
      };
    });
  }

  protected async rawExecuteQuery(q: string, options: any): Promise<SybaseResult> {
    const run = async (conn: PooledConnection) => {
      const result = await conn.query(q, [], {
        rowMode: options.arrayMode ? 'array' : 'object',
        signal: options.signal,
      });
      const first = result.resultSets[0];
      return {
        columns: (first?.columns ?? []).map((c) => ({ name: c.name, type: c.type })),
        rows: first?.rows ?? [],
        arrayMode: !!options.arrayMode,
        resultSets: result.resultSets,
        rowCounts: result.rowCounts,
      };
    };
    return options.connection ? await run(options.connection) : await this.connector.withConnection(run);
  }
}
