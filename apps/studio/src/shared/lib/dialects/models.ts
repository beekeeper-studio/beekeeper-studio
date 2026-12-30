import _ from 'lodash'
import CodeMirror from 'codemirror'
import { Version } from '@/common/version'
import { ExtendedTableColumn } from '@/lib/db/models'

const communityDialects = ['postgresql', 'greengage', 'sqlite', 'sqlserver', 'mysql', 'starrocks', 'redshift', 'bigquery', 'bedrock', 'redis'] as const
const ultimateDialects = ['oracle', 'cassandra', 'firebird', 'clickhouse', 'mongodb', 'duckdb', 'sqlanywhere', 'surrealdb', 'trino', 'dynamodb', 'snowflake'] as const

export const Dialects = [...communityDialects, ...ultimateDialects] as const

interface ImportDefaultDataTypes {
  stringType?: string
  longStringType?: string
  dateType?: string
  booleanType?: string
  integerType?: string
  numberType?: string
  defaultType: string
}

export const SpecialTypes = ['autoincrement']
export type Dialect = typeof Dialects[number]

export function isUltimateDialect(d: any) {
  return ultimateDialects.includes(d)
}
export function dialectFor(s: string): Dialect | null {
  switch (s) {
    case 'cockroachdb':
      return 'postgresql'
    case 'greengage':
      return 'greengage'
    case 'mariadb':
    case 'tidb':
      return 'mysql'
    case 'starrocks':
      return 'starrocks';
    case 'libsql':
      return 'sqlite'
    case 'mssql':
      return 'sqlserver'
    case 'scylladb':
      return 'cassandra'
    case 'bedrock':
      return 'sqlite'
    default:
      return Dialects.find((d) => d === s) || null
  }
}


export const DialectTitles: {[K in Dialect]: string} = {
  postgresql: "Postgres",
  greengage: "GreengageDB",
  mysql: "MySQL",
  starrocks: "StarRocks",
  sqlserver: "SQL Server",
  redshift: "Amazon Redshift",
  sqlite: "SQLite",
  cassandra: "Apache Cassandra",
  bigquery: "BigQuery",
  firebird: "Firebird",
  oracle: "Oracle Database",
  duckdb: "DuckDB",
  clickhouse: "ClickHouse",
  mongodb: "MongoDB",
  sqlanywhere: 'SqlAnywhere',
  trino: 'Trino',
  surrealdb: 'SurrealDB',
  bedrock: 'Bedrock',
  redis: 'Redis',
  dynamodb: 'Amazon DynamoDB',
  snowflake: 'Snowflake'
}

export const KnexDialects = ['postgres', 'sqlite3', 'mssql', 'redshift', 'mysql', 'oracledb', 'firebird', 'cassandra-knex']
export type KnexDialect = typeof KnexDialects[number]

export function KnexDialect(d: Dialect): KnexDialect {
  if (d === 'sqlserver') return 'mssql'
  if (d === 'sqlanywhere') return 'mssql';
  if (d === 'sqlite') return 'sqlite3'
  if (d === 'oracle') return 'oracledb'
  if (d === 'cassandra') return 'cassandra-knex'
  if (d === 'greengage') return 'postgres'
  return d as KnexDialect
}
// REF: https://github.com/sql-formatter-org/sql-formatter/blob/master/docs/language.md#options
export type FormatterDialect = 'postgresql' | 'mysql' | 'mariadb' | 'sql' | 'tsql' | 'redshift' | 'plsql' | 'db2' | 'sqlite' | 'trino' | 'snowflake' | 'clickhouse'
export function FormatterDialect(d: Dialect): FormatterDialect {
  if (!d) return 'mysql'
  if (d === 'sqlserver') return 'tsql'
  if (d === 'sqlite') return 'sqlite'
  if (d === 'oracle') return 'plsql'
  if (d === 'postgresql') return 'postgresql'
  if (d === 'greengage') return 'postgresql'
  if (d === 'redshift') return 'redshift'
  if (d === 'cassandra') return 'sql'
  if (d === 'duckdb') return 'sql'
  if (d === 'trino') return 'trino'
  if (d === 'surrealdb') return 'sql'
  if (d === 'snowflake') return 'snowflake'
  if (d === 'clickhouse') return 'clickhouse'
  return 'mysql' // we want this as the default
}

// formatOptionsFor — returns sql-formatter config. For dialects sql-formatter
// knows, returns `{ language }`; for custom dialects (PartiQL) returns
// `{ dialect: <DialectOptions> }`. Consume via `safeSqlFormat`, which dispatches
// to either `format` or `formatDialect`.
import type { DialectOptions } from 'sql-formatter'
import { partiqlDialect } from './partiqlFormatter'

export type FormatterOptions =
  | { language: FormatterDialect }
  | { dialect: DialectOptions }

export function formatOptionsFor(d: Dialect): FormatterOptions {
  if (d === 'dynamodb') {
    return { dialect: partiqlDialect }
  }
  return { language: FormatterDialect(d) }
}


export class ColumnType {
  public name: string
  public supportsLength: boolean
  public defaultLength: number
  constructor(name: string, supportsLength?: boolean, defaultLength = 255) {
    this.name = name
    this.supportsLength = supportsLength
    this.defaultLength = defaultLength
  }

  get pretty() {
    if (this.supportsLength) {
      return `${this.name.toUpperCase()}(${this.defaultLength})`
    }
    return this.name.toUpperCase()
  }
}

export function isEditableColumnType(dialectData: DialectData, dataType?: string): boolean {
  const { editableColumnTypes } = dialectData ?? {}
  return !editableColumnTypes || editableColumnTypes.includes(dataType?.toLowerCase())
}

export interface DialectData {
  queryDialectOverride?: string,
  columnTypes?: ColumnType[],
  constraintActions?: string[]
  importDataType?: ImportDefaultDataTypes
  wrapIdentifier?: (s: string) => string
  editorFriendlyIdentifier?: (s: string) => string
  escapeString?: (s: string, quote?: boolean) => string
  wrapLiteral?: (s: string) => string
  unwrapIdentifier?: (s: string) => string
  textEditorMode?: CodeMirror.EditorConfiguration['mode']
  defaultSchema?: string
  /** Databases users must never drop from the UI (lowercase). */
  systemDatabases?: string[];
  usesOffsetPagination?: boolean
  requireDataset?: boolean,
  disallowedSortColumns?: string[],
  /** Only columns of these types can be edited in the table view, when set */
  editableColumnTypes?: readonly string[],
  rawFilterPlaceholder?: string,
  /** Is it called "sql" or "code" in this dialect? */
  sqlLabel: "SQL" | "code";
  disabledFeatures?: {
    manualCommit?: boolean
    resultEditing?: boolean
    rawFilters?: boolean
    builderFilters?: boolean
    shell?: boolean
    queryEditor?: boolean
    informationSchema?: {
      extra?: boolean
    }
    tableTable?: boolean,
    indexes?: boolean,
    alter?: {
      addColumn?: boolean
      dropColumn?: boolean
      renameColumn?: boolean
      alterColumn?: boolean
      alterDefault?: boolean
      multiStatement?: boolean
      addConstraint?: boolean
      dropConstraint?: boolean
      everything?: boolean
      indexes?: boolean
      renameSchema?: boolean
      renameTable?: boolean
      renameView?: boolean
      reorderColumn?: boolean
    },
    triggers?: boolean,
    relations?: boolean,
    constraints?: {
      onUpdate?: boolean,
      onDelete?: boolean
    }
    index?: {
      id?: boolean,
      desc?: boolean,
      primary?: boolean
    }
    primary?: boolean // for mongo
    defaultValue?: boolean
    nullable?: boolean
    createIndex?: boolean
    comments?: boolean
    filterWithOR?: boolean
    backup?: boolean
    truncateElement?: boolean
    exportTable?: boolean
    createTable?: boolean
    dropTable?: boolean
    dropSchema?: boolean
    collations?: boolean
    importFromFile?: boolean,
    headerSort?: boolean,
    duplicateTable?: boolean,
    export?: {
      sql?: boolean,
      stream?: boolean
    }
    schema?: boolean
    multipleDatabases?: boolean
    addDatabase?: boolean
    dropDatabase?: boolean
    generatedColumns?: boolean
    transactions?: boolean
    chunkSizeStream?: boolean
    binaryColumn?: boolean
    initialSort?: boolean
    sqlCreate?: boolean
    foreignKeys?: boolean
    compositeKeys?: boolean    // Whether composite keys are supported
    schemaValidation?: boolean  // Whether schema validation features are disabled
    readOnlyPrimaryKeys?: boolean  // Whether primary keys are read-only
  },
  notices?: {
    infoSchema?: string
    infoIndexes?: string
    infoRelations?: string
    infoTriggers?: string
    infoCreateTable?: string
    tableTable?: string
    query?: string
  },
  versionWarnings?: { minVersion?: Version, warning?: string }[]
  defaultColumnType?: string
  charsets?: string[]|null
  boolean?: {
    true: any
    false: any
  }
}

export const defaultConstraintActions = [
  'NO ACTION',
  'SET NULL',
  'SET DEFAULT',
  'CASCADE'
]


export function defaultEscapeString(value: string, quote?: boolean): string {
  if (!value) return null
  const result = `${value.toString().replaceAll(/'/g, "''")}`
  return quote ? `'${result}'` : result
}

export function defaultWrapLiteral(str: string): string {
  return str ? str.replaceAll(/;/g, '') : '';
}

export function defaultWrapIdentifier(value: string): string {
  return value ? `"${value.replaceAll(/"/g, '""')}"` : ''
}

const maybeWrapIdentifierRegex = /(?:[^a-z0-9_]|^\d)/;

export function friendlyNormalizedIdentifier(value: string, quote: '`' | "'" | '"' = '"', tester?: RegExp): string {
  const regex = tester || maybeWrapIdentifierRegex
  return regex.test(value) ? `${quote}${value}${quote}` : value;
}

export interface SchemaConfig {
  dataType: string
  nullable?: boolean
  unsigned?: boolean
  comment?: string
  defaultValue?: string
  primaryKey?: boolean
  extra?: string
}

// this is the flattened structure we actually render in a component
export interface SchemaItem extends SchemaConfig {
  columnName: string
}

export interface Schema {
  name: string
  schema?: string
  columns: SchemaItem[]
}

export interface SchemaItemChange {
  changeType: 'columnName' | 'dataType' | 'nullable' | 'defaultValue' | 'comment' | 'extra' | 'position'
  columnName: string
  newValue: string | boolean | null
}

export interface CreateTableSpec {
  table: string
}

export interface AlterTableSpec {
  table: string
  schema?: string
  database?: string
  alterations?: SchemaItemChange[]
  adds?: SchemaItem[]
  drops?: string[]
  reorder? : { newOrder: ExtendedTableColumn[], oldOrder: ExtendedTableColumn[] } | null
}

export interface PartitionExpressionChange {
  partitionName: string
  newValue: string
}

export interface PartitionItem {
  name: string
  expression: string
}

export interface AlterPartitionsSpec {
  table: string
  alterations?: PartitionExpressionChange[]
  adds?: PartitionItem[]
  detaches?: string[]
}

export const AdditionalMongoOrders = [ '2d', '2dsphere', 'text', 'geoHaystack', 'hashed' ];

export interface IndexColumn {
  name: string
  order?: 'ASC' | 'DESC' | '2d' | '2dsphere' | 'text' | 'geoHaystack' | 'hashed' | number // after DESC is for mongo only
  prefix?: number | null // MySQL Only
}

export interface CreateIndexSpec {
  name?: string
  columns: IndexColumn[]
  unique: boolean
  order?: 'ASC' | 'DESC' // Set order for entire index. Used in firebird.
  prefix?: number | null // MySQL Only
}

export interface DropIndexSpec {
  name: string
}

export interface IndexAlterations {
  additions: CreateIndexSpec[]
  drops: DropIndexSpec[]
  table: string
  schema?: string
}



export interface CreateRelationSpec {
  toTable: string;
  toSchema?: string;
  toColumn: string;
  fromColumn: string;
  constraintName?: string;
  onUpdate?: string;
  onDelete?: string;
}


export type DialectConfig = {
  [K in Dialect]?: SchemaConfig
}


/**
 * One column of a foreign key as read from a database catalog. Drivers map
 * their catalog rows to this shape (see `BasicDatabaseClient.parseForeignKeyRow`)
 * and `groupForeignKeyRows` assembles the rows into `TableKey`s, so every
 * driver handles composite keys, column order and naming collisions the same way.
 */
export interface ForeignKeyRow {
  /** Engines without named constraints (SQLite) report a per-table id instead. */
  constraintName?: string;
  fromSchema: string;
  fromTable: string;
  fromColumn: string;
  toSchema: string;
  toTable: string;
  toColumn: string;
  /**
   * Position of the column within its constraint; only the relative order
   * matters. When every row of a constraint carries one the columns are
   * ordered by it, otherwise the input order is kept.
   */
  ordinalPosition?: number;
  onUpdate?: string;
  onDelete?: string;
}

/**
 * A foreign key. Single-column keys expose `fromColumn` / `toColumn` as
 * strings; composite keys expose them as arrays paired by index.
 */
export interface TableKey extends Omit<ForeignKeyRow, 'fromColumn' | 'toColumn' | 'ordinalPosition'> {
  isComposite: boolean;
  fromColumn: string | string[];
  toColumn: string | string[];
}

export interface RelationAlterations {
  additions: CreateRelationSpec[],
  drops: string[]
  table: string
  schema?: string
}
