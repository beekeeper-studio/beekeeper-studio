import { SupportedFeatures, FilterOptions, TableOrView, Routine, TableColumn, SchemaFilterOptions, DatabaseFilterOptions, TableChanges, OrderBy, TableFilter, TableResult, StreamResults, CancelableQuery, ExtendedTableColumn, PrimaryKeyColumn, TableProperties, TableIndex, TableTrigger, TableInsert, NgQueryResult, TablePartition, TableUpdateResult, ImportFuncOptions, DatabaseEntity, BksField, FieldDescriptor, FieldReadOnlyReason, ServerStatistics, FieldEditData, PluginExecuteOptions } from '../models';
import { AlterPartitionsSpec, AlterTableSpec, CreateTableSpec, ForeignKeyRow, IndexAlterations, RelationAlterations, TableKey } from '@shared/lib/dialects/models';
import { buildInsertQueries, buildInsertQuery, errorMessages, groupForeignKeyRows, isAllowedReadOnlyQuery, joinQueries, applyChangesSql } from './utils';
import { Knex } from 'knex';
import _ from 'lodash'
import { ChangeBuilderBase } from '@shared/lib/sql/change_builder/ChangeBuilderBase';
import { ConnectionType, DatabaseElement, IBasicDatabaseClient, IDbConnectionDatabase } from '../types';
import rawLog from "@bksLogger";
import { IDbConnectionServer } from '../backendTypes';
import { Dialect as IdentifierDialect, IdentifyResult } from 'sql-query-identifier/lib/defines';
import { Options } from 'sql-query-identifier';
import { Transcoder } from '../serialization/transcoders';
import { DatabaseConnector, NoopConnector } from './DatabaseConnector';
import { ColumnReference, TableReference } from 'sql-query-identifier/lib/defines';
import { safelyIdentify } from '../sql_tools';

const log = rawLog.scope('BasicDatabaseClient');
const logger = () => log;

export type TableColumnMap = Record<string, Record<string, ExtendedTableColumn>>;

export interface ExecutionContext {
    executedBy: 'user' | 'app'
    location: string // eg tab name or ID
    purpose?: string // why
    details?: string // any useful details
}

// we're assuming that the params have been resolved already
export interface QueryLogOptions {
    options: any // just whatever options the database driver provides.
    status: 'completed' | 'failed'
    error?: string
}

interface TableMetadata {
  name: string,
  alias?: string,
  schema?: string,
  database?: string,
  isEditable?: boolean,
  columns: ExtendedTableColumn[],
  pks: PrimaryKeyColumn[]
}

// this provides the ability to get the current tab information, plus provides
// a way to log the data to a table in the app sqlite.
// this is a useful design if BKS ever gains a web version.
// it returns an ID to use
export interface AppContextProvider {
    getExecutionContext(): ExecutionContext
    logQuery(query: string, options: QueryLogOptions, context: ExecutionContext ): Promise<number | string>
}

export const NoOpContextProvider: AppContextProvider = {
  getExecutionContext(): ExecutionContext {
    return null;
  },
  logQuery(_query: string, _options: QueryLogOptions, _context: ExecutionContext): Promise<number | string> {
    return null;
  }
};

export interface BaseQueryResult {
  columns: { name: string, type?: string | number | any }[]
  rows: any[][] | Record<string, any>[];
  arrayMode: boolean;
}

// raw result type is specific to each database implementation
export abstract class BasicDatabaseClient<RawResultType extends BaseQueryResult = BaseQueryResult, Conn = null> implements IBasicDatabaseClient {
  knex: Knex | null;
  contextProvider: AppContextProvider;
  dialect: IdentifierDialect;
  // TODO (@day): this can be cleaned up when we fix configuration
  readOnlyMode = false;
  server: IDbConnectionServer;
  database: IDbConnectionDatabase;
  db: string;
  connectionType: ConnectionType;
  connErrHandler: (msg: string) => void = null;
  reservedConnections: Map<number, Conn> = new Map<number, Conn>();
  transcoders: Transcoder<any, any>[] = [];
  connector: DatabaseConnector | NoopConnector;

  constructor(knex: Knex | null, contextProvider: AppContextProvider, server: IDbConnectionServer, database: IDbConnectionDatabase) {
    this.knex = knex;
    this.contextProvider = contextProvider
    this.server = server;
    this.database = database;
    this.db = database?.database
    this.connectionType = this.server?.config.client;
    this.connector = new NoopConnector({ server, database });
  }

  set connectionHandler(fn: (msg: string) => void) {
    this.connErrHandler = fn;
  }

  abstract getBuilder(table: string, schema?: string): ChangeBuilderBase | Promise<ChangeBuilderBase>;

  // DB Metadata ****************************************************************
  abstract supportedFeatures(): Promise<SupportedFeatures>;
  abstract versionString(): Promise<string>;

  async defaultSchema(): Promise<string | null> {
    return null
  }

  async getCompletions(_cmd: string): Promise<string[]> {
    return [];
  }

  async getShellPrompt(): Promise<string> {
    return '';
  }
  // ****************************************************************************

  // Connection *****************************************************************
  async connect(signal?: AbortSignal): Promise<void> {
    /* eslint no-param-reassign: 0 */
    if (this.database.connecting) {
      throw new Error('There is already a connection in progress for this database. Aborting this new request.');
    }

    try {
      this.database.connecting = true;

      // terminate any previous lost connection for this DB
      if (this.database.connected) {
        await this.disconnect();
      } else if (this.connector.isConnected && !(this.connector instanceof NoopConnector)) {
        // Not every client sets database.connected. Without this a reconnect returns early
        // from connector.connect() and keeps the old pool and its credentials, so it should
        // build them again the way a fresh connect does (#5128).
        await this.connector.disconnect();
      }

      await this.connector.connect({ signal });
    } catch (err) {
      logger().error('Connection error %j', err);
      // this.disconnect(this.server, this.database);
      throw new Error('Database Connection Error: ' + err.message || String(err));
    } finally {
      this.database.connecting = false;
    }
  }
  async disconnect(): Promise<void> {
    this.database.connecting = false;
    if (this.server.db[this.database.database]) {
      // delete this.server.db[this.database.database]
    }
    await this.knex?.destroy();
    await this.connector.disconnect();
  }
  // ****************************************************************************

  // List schema information ****************************************************
  abstract listTables(filter?: FilterOptions): Promise<TableOrView[]>;
  abstract listViews(filter?: FilterOptions): Promise<TableOrView[]>;
  abstract listRoutines(filter?: FilterOptions): Promise<Routine[]>;
  abstract listMaterializedViewColumns(table: string, schema?: string): Promise<TableColumn[]>;
  abstract listTableColumns(table?: string, schema?: string): Promise<ExtendedTableColumn[]>;
  abstract listTableTriggers(table: string, schema?: string): Promise<TableTrigger[]>;
  abstract listTableIndexes(table: string, schema?: string): Promise<TableIndex[]>;
  abstract listSchemas(filter?: SchemaFilterOptions): Promise<string[]>;
  abstract getTableReferences(table: string, schema?: string): Promise<string[]>;
  /** @alias `getOutgoingKeys` */
  async getTableKeys(table: string, schema?: string): Promise<TableKey[]> {
    return await this.getOutgoingKeys(table, schema);
  }

  /**
   * Get all foreign keys **defined by** the given table (outgoing relations).
   */
  abstract getOutgoingKeys(_table: string, _schema?: string): Promise<TableKey[]>;

  /**
   * Get all foreign keys that **reference** the given table (incoming relations).
   */
  abstract getIncomingKeys(_table: string, _schema?: string): Promise<TableKey[]>;

  /**
   * Map one row of a driver's foreign key query to a `ForeignKeyRow`. The
   * default reads the column names shared by the queries in each driver's
   * `scripts.ts`: constraint_name, from_schema, from_table, from_column,
   * to_schema, to_table, to_column, ordinal_position, on_update, on_delete.
   * Drivers whose catalog cannot be shaped that way override it.
   */
  protected parseForeignKeyRow(row: any): ForeignKeyRow {
    return {
      constraintName: row.constraint_name == null ? undefined : String(row.constraint_name),
      fromSchema: row.from_schema ?? '',
      fromTable: row.from_table,
      fromColumn: row.from_column,
      toSchema: row.to_schema ?? '',
      toTable: row.to_table,
      toColumn: row.to_column,
      ordinalPosition: row.ordinal_position == null ? undefined : Number(row.ordinal_position),
      onUpdate: row.on_update ?? undefined,
      onDelete: row.on_delete ?? undefined,
    };
  }

  /** Map the rows of a foreign key query and group them into `TableKey`s. */
  protected parseForeignKeys(rows: any[]): TableKey[] {
    return groupForeignKeyRows(rows.map((row) => this.parseForeignKeyRow(row)));
  }

  listTablePartitions(_table: string, _schema?: string): Promise<TablePartition[]> {
    return Promise.resolve([])
  }

  executeCommand(_commandText: string): Promise<NgQueryResult[]> {
    return Promise.resolve([]);
  }

  async getResultEditData(queryText: string, fields: FieldDescriptor[]): Promise<FieldEditData[]> {
    if (!queryText) throw new Error('No query text to identify for this result')

    const { queries: commands, error } = safelyIdentify(queryText, { identifyTables: true, identifyColumns: true, dialect: this.dialect });

    if (error) {
      // We can't do anything with the fallback identify result, so we panic
      log.error(error.message);
      throw new Error('Error identifying query, please file an issue');
    }

    if (commands.length !== 1) return [];

    const command = commands[0];
    if (command?.executionType !== 'LISTING') return [];

    // Actually query the database for table information (pks, columns)
    const tableData = await this.fetchTableMetadata(command);

    const instanceCounter = new Map<string, number>(fields.map((f) => [f.name, 0]));

    const columns: ColumnReference[] = this.expandWildcards(command.columns, tableData);

    return fields.map((field) => {
      const maybeColumns = columns.filter((c) =>
        (!c.alias && c.name === field.name) ||
        (!!c.alias && c.alias === field.name)
      );
      let fieldColumn: ColumnReference = null;
      let editData: FieldEditData = {
        id: field.id,
        editable: false
      };

      // I know this looks annoying, but this handles duplication in the result set
      // For instance if someone joins two tables and both have a last_updated column that
      // ends up in the data, we will go off of position in the query (ie first grab the
      // first instance of last_updated, then grab the second, etc)
      if (maybeColumns && maybeColumns.length > 0) {
        try {
          fieldColumn = maybeColumns[instanceCounter.get(field.name)];
          instanceCounter.set(field.name, instanceCounter.get(field.name) + 1);
        } catch {
          log.warn('Something has gone wrong with the weird instance counting logic');
        }
      }

      // Couldn't match output field to column referenced in the query
      if (!fieldColumn) {
        editData.readOnlyReason = FieldReadOnlyReason.ImproperMapping;
        return editData;
      }

      let table: TableMetadata;

      if (fieldColumn.table) {
        table = tableData.find((t) => this.matchesTable(fieldColumn, t))
      } else {
        table = tableData.find((t) => t.columns.some((c) => c.columnName === fieldColumn.name ))
      }

      if (!table) {
        editData.readOnlyReason = FieldReadOnlyReason.NoLinkedTable;
        return editData;
      }

      const tableColumn = table.columns.find((c) => c.columnName === fieldColumn.name);

      if (!tableColumn) {
        editData.readOnlyReason = FieldReadOnlyReason.ImproperMapping;
        return editData;
      }

      editData = {
        id: field.id,
        editable: false,
        columnName: fieldColumn.name,
        linkedTable: table.name,
        linkedSchema: table.schema,
        isPK: false,
        generated: tableColumn.generated,
        nullable: tableColumn.nullable,
        array: tableColumn.array,
        dataType: tableColumn.dataType,
        enumValues: tableColumn.enumValues,
        bksField: tableColumn.bksField,
      };

      editData.isPK = table.pks.some((pk) => pk.columnName === fieldColumn.name);

      if (!table.isEditable) {
        // In the future we could actually say what PK we are missing?
        editData.readOnlyReason = FieldReadOnlyReason.MissingPK;
        return editData;
      }

      editData.editable = !editData.isPK && !tableColumn.generated;

      return editData;
    })
  }

  abstract query(queryText: string, tabId?: number, options?: any): Promise<CancelableQuery>;
  abstract executeQuery(queryText: string, options?: PluginExecuteOptions & Record<string, any>): Promise<NgQueryResult[]>;
  abstract listDatabases(filter?: DatabaseFilterOptions): Promise<string[]>;
  abstract getTableProperties(table: string, schema?: string): Promise<TableProperties | null>;
  abstract getQuerySelectTop(table: string, limit: number, schema?: string): Promise<string>;
  abstract listMaterializedViews(filter?: FilterOptions): Promise<TableOrView[]>;
  abstract getPrimaryKey(table: string, schema?: string): Promise<string | null>;
  abstract getPrimaryKeys(table: string, schema?: string): Promise<PrimaryKeyColumn[]>;

  /** The table, view or materialized view with this name, or null. */
  async entityExists(name: string, schema?: string): Promise<TableOrView | null> {
    const filter = { schema: schema ?? null };
    // Not every driver fills in entityType.
    const entities: TableOrView[] = [
      ...(await this.listTables(filter)).map((t) => ({ ...t, entityType: "table" as const })),
      ...(await this.listViews(filter)).map((v) => ({ ...v, entityType: "view" as const })),
      ...(await this.listMaterializedViews(filter)).map((v) => ({ ...v, entityType: "materialized-view" as const })),
    ];
    return entities.find((e) => e.name === name) ?? null;
  }

  async tableExists(table: string, schema?: string): Promise<boolean> {
    const tables = await this.listTables({ schema: schema ?? null });
    return tables.some((t) => t.name === table);
  }
  // ****************************************************************************

  // Create Structure ***********************************************************
  abstract listCharsets(): Promise<string[]>
  abstract getDefaultCharset(): Promise<string>
  abstract listCollations(charset: string): Promise<string[]>
  abstract createDatabase(databaseName: string, charset: string, collation: string): Promise<string>
  abstract createDatabaseSQL(): Promise<string>
  abstract getTableCreateScript(table: string, schema?: string): Promise<string>;
  abstract getViewCreateScript(view: string, schema?: string): Promise<string[]>;
  async getMaterializedViewCreateScript(_view: string, _schema?: string): Promise<string[]> {
    return [];
  }
  abstract getRoutineCreateScript(routine: string, type: string, schema?: string, id?: string): Promise<string[]>;

  // This is just for Mongo, calling it createTable in case we want to use it for other dbs in the future
  async createTable(_table: CreateTableSpec): Promise<void> {
    return Promise.resolve();
  }

  // MongoDB-specific schema validation methods
  async getCollectionValidation(_collection: string): Promise<any> {
    log.debug('getCollectionValidation is only implemented for MongoDB');
    return Promise.resolve(null);
  }

  async getServerStatistics(): Promise<ServerStatistics | null> {
    return null;
  }

  async setCollectionValidation(_params: any): Promise<void> {
    log.debug('setCollectionValidation is only implemented for MongoDB');
    return Promise.resolve();
  }
  // ****************************************************************************

  // Make Changes ***************************************************************
  // all of these can be handled by the change builder, which we can get for any connection
  async alterTableSql(change: AlterTableSpec): Promise<string> {
    const { table, schema } = change
    const builder = await this.getBuilder(table, schema)
    return builder.alterTable(change)
  }

  async alterTable(change: AlterTableSpec): Promise<void> {
    const sql = await this.alterTableSql(change)
    if (!sql) {
      // No SQL generated (e.g., no changes or schemaless database)
      return
    }
    await this.executeQuery(sql)
  }

  async alterIndexSql(changes: IndexAlterations): Promise<string | null> {
    const { table, schema, additions, drops } = changes
    const changeBuilder = await this.getBuilder(table, schema)
    const newIndexes = changeBuilder.createIndexes(additions)
    const droppers = changeBuilder.dropIndexes(drops)
    return [newIndexes, droppers].filter((f) => !!f).join(";")
  }

  async alterIndex(changes: IndexAlterations): Promise<void> {
    const sql = await this.alterIndexSql(changes);
    await this.executeQuery(sql)
  }

  async alterRelationSql(changes: RelationAlterations): Promise<string | null> {
    const { table, schema } = changes
    const builder = await this.getBuilder(table, schema)
    const creates = builder.createRelations(changes.additions)
    const drops = builder.dropRelations(changes.drops)
    return [creates, drops].filter((f) => !!f).join(";")
  }

  async alterRelation(changes: RelationAlterations): Promise<void> {
    const query = await this.alterRelationSql(changes)
    await this.executeQuery(query)
  }

  async alterPartitionSql(_changes: AlterPartitionsSpec): Promise<string | null> {
    return ''
  }

  async alterPartition(_changes: AlterPartitionsSpec): Promise<void> {
    return;
  }

  async applyChangesSql(changes: TableChanges): Promise<string> {
    await this.deserializeTableChanges(changes);
    return applyChangesSql(changes, this.knex);
  }

  async applyChanges(changes: TableChanges, tabId?: number): Promise<TableUpdateResult[]> {
    await this.deserializeTableChanges(changes);
    return await this.executeApplyChanges(changes, tabId);
  }

  abstract executeApplyChanges(changes: TableChanges, tabId?: number): Promise<TableUpdateResult[]>;

  abstract setTableDescription(table: string, description: string, schema?: string): Promise<string>;

  abstract setElementNameSql(elementName: string, newElementName: string, typeOfElement: DatabaseElement, schema?: string): Promise<string>;

  async setElementName(elementName: string, newElementName: string, typeOfElement: DatabaseElement, schema?: string): Promise<void> {
    const sql = await this.setElementNameSql(elementName, newElementName, typeOfElement, schema)
    if (!sql) {
      throw new Error(`Cannot rename element ${elementName} to ${newElementName} of type ${typeOfElement}`);
    }
    await this.driverExecuteSingle(sql);
  }

  abstract dropElement(elementName: string, typeOfElement: DatabaseElement, schema?: string): Promise<void>;

  abstract truncateElementSql(elementName: string, typeOfElement: DatabaseElement, schema?: string): Promise<string>;

  async truncateElement(elementName: string, typeOfElement: DatabaseElement, schema?: string): Promise<void> {
    const sql = await this.truncateElementSql(elementName, typeOfElement, schema);
    if (!sql) {
      throw new Error(`Cannot truncate element ${elementName} of type ${typeOfElement}`);
    }
    await this.driverExecuteSingle(sql);
  }

  abstract truncateAllTables(schema?: string): Promise<void>;
  // ****************************************************************************

  // ****************************************************************************
  // ****************************************************************************

  // For TableTable *************************************************************
  abstract getTableLength(table?: string, schema?: string): Promise<number>;
  abstract selectTop(table: string, offset: number, limit: number, orderBy: OrderBy[], filters: string | TableFilter[], schema?: string, selects?: string[]): Promise<TableResult>;
  abstract selectTopSql(table: string, offset: number, limit: number, orderBy: OrderBy[], filters: string | TableFilter[], schema?: string, selects?: string[]): Promise<string>;
  abstract selectTopStream(table: string, orderBy: OrderBy[], filters: string | TableFilter[], chunkSize: number, schema?: string): Promise<StreamResults>;
  // ****************************************************************************

  // For Export *****************************************************************
  abstract queryStream(query: string, chunkSize: number): Promise<StreamResults>;
  // ****************************************************************************

  // For Import *****************************************************************
  async importStepZero(_table: TableOrView, _options?: { connection: any }): Promise<any> {
    return null
  }
  async importBeginCommand(_table: TableOrView, _importOptions?: ImportFuncOptions): Promise<any> {
    return null
  }

  async importTruncateCommand (_table: TableOrView, _importOptions?: ImportFuncOptions): Promise<any> {
    return null
  }

  async importLineReadCommand (_table: TableOrView, _sqlString: string|string[], _importOptions?: ImportFuncOptions): Promise<any> {
    return null
  }

  async importCommitCommand (_table: TableOrView, _importOptions?: ImportFuncOptions): Promise<any> {
    return null
  }

  async importRollbackCommand (_table: TableOrView, _importOptions?: ImportFuncOptions): Promise<any> {
    return null
  }

  async importFinalCommand (_table: TableOrView, _importOptions?: ImportFuncOptions): Promise<any> {
    return null
  }

  protected async runWithConnection<T>(_child: (c: any) => Promise<T>): Promise<T> {
    throw new Error(`runWithConnection not implemented for ${this.dialect}`);
  }

  async importFile(
    table: TableOrView,
    importScriptOptions: ImportFuncOptions,
    readStream: (b: {[key: string]: any}, executeOptions?: any, c?: string) => Promise<any>,
    createTableSql?: string
  ) {
    const {
      executeOptions,
      importerOptions,
      storeValues
    } = importScriptOptions;

    return await this.runWithConnection(async (connection) => {
      try {
        executeOptions.connection = connection
        importScriptOptions.clientExtras = await this.importStepZero(table, { connection })
        await this.importBeginCommand(table, importScriptOptions)
        if (storeValues.createNewTable) {
          await this.rawExecuteQuery(createTableSql, {}) as RawResultType[]
        }
        if (storeValues.truncateTable) {
          await this.importTruncateCommand(table, importScriptOptions)
        }

        const readOptions = {
          connection,
          ...importScriptOptions.clientExtras
        };
        const result = await readStream(importerOptions, readOptions, storeValues.fileName)
        if (result.aborted) {
          throw new Error(`Import aborted: ${result.error}`);
        }
        await this.importCommitCommand(table, importScriptOptions)
      } catch (err) {
        log.error('Error importing data: ', err)
        await this.importRollbackCommand(table, importScriptOptions)
        throw err;
      } finally {
        await this.importFinalCommand(table, importScriptOptions)
      }
    })
  }

  async getImportSQL(importedData: any[], tableName: string, schema: string = null, runAsUpsert = false): Promise<string | string[]> {
    const queries = []
    const primaryKeysPromise = await this.getPrimaryKeys(tableName, schema)
    const primaryKeys = primaryKeysPromise.map(v => v.columnName)
    const createUpsertFunc = this.createUpsertFunc ?? null
    queries.push(buildInsertQueries(this.knex, importedData, { runAsUpsert, primaryKeys, createUpsertFunc }).join(';'))
    return joinQueries(queries)
  }
  // ****************************************************************************

  // Duplicate Table ************************************************************
  abstract duplicateTable(tableName: string, duplicateTableName: string, schema?: string): Promise<void>;
  abstract duplicateTableSql(tableName: string, duplicateTableName: string, schema?: string): Promise<string>;
  // ****************************************************************************

  /** Sync a database file to remote database. This is a LibSQL specific feature. */
  async syncDatabase(): Promise<void> {
    throw new Error("Not implemented");
  }

  protected createUpsertFunc: ((table: DatabaseEntity, data: {[key: string]: any}, primaryKey: string[]) => string) | null = null

  async getInsertQuery(tableInsert: TableInsert, runAsUpsert = false): Promise<string> {
    const columns = await this.listTableColumns(tableInsert.table, tableInsert.schema);
    tableInsert.data.forEach((row) => {
      Object.keys(row).forEach((key) => {
        row[key] = this.deserializeValue(row[key]);
      })
    })
    const primaryKeysPromise = await this.getPrimaryKeys(tableInsert.table, tableInsert.schema)
    const primaryKeys = primaryKeysPromise.map(v => v.columnName)
    return buildInsertQuery(this.knex, tableInsert, { columns, runAsUpsert, primaryKeys, createUpsertFunc: this.createUpsertFunc });
  }

  abstract wrapIdentifier(value: string): string;

  // structure to allow logging of all queries to a query log
  protected abstract rawExecuteQuery(q: string, options: any): Promise<RawResultType | RawResultType[]>

  protected async checkIsConnected(): Promise<boolean> {
    try {
      await this.rawExecuteQuery('SELECT 1', {});
      return true;
    } catch (_e) {
      return false;
    }
  }

  protected abstract parseTableColumn(column: any): BksField

  protected parseQueryResultColumns(qr: RawResultType): BksField[] {
    return qr.columns.map((c) => ({
      name: c.name,
      bksType: "UNKNOWN",
    }));
  }

  /** Serializes and mutates an array of rows based on their fields */
  protected async serializeQueryResult(qr: RawResultType, fields: BksField[]): Promise<Record<string, any>[]> {
    // No transcoders, just return the raw result
    if (this.transcoders.length === 0) {
      return qr.rows;
    }

    const fieldTranscoders: Record<string, Transcoder<any, any>> = {}

    // Find transcoders by fields
    fields.forEach((field, idx) => {
      this.transcoders.forEach((transcoder) => {
        if (transcoder.serializeCheckByField(field)) {
          fieldTranscoders[qr.arrayMode ? idx : field.name] = transcoder
        }
      })
    })

    // Mutate rows based on the found transcoders
    for (const row of qr.rows) {
      Object.entries(fieldTranscoders).forEach(([key, transcoder]) => {
        row[key] = transcoder.serialize(row[key])
      })
    }

    return qr.rows;
  }

  protected getTableMapKey(table: string, schema?: string) {
    return `${schema ?? ''}.${table}`
  }

  protected async deserializeTableChanges(changes: TableChanges, columns?: TableColumnMap) {
    // No transcoders, just return the raw result
    if (this.transcoders.length === 0) {
      return changes
    }

    changes.inserts?.forEach((ins) => {
      const table = columns ? columns[this.getTableMapKey(ins.table, ins.schema)] : null;
      ins.data.forEach((row) => {
        Object.keys(row).forEach((key) => {
          row[key] = this.deserializeValue(row[key], table ? table[key] : null)
        })
      })
    })

    changes.updates?.forEach((upd) => {
      const table = columns ? columns[this.getTableMapKey(upd.table, upd.schema)] : null;
      upd.primaryKeys.forEach((pk) => {
        pk.value = this.deserializeValue(pk.value, table ? table[pk.column] : null);
      })
      upd.value = this.deserializeValue(upd.value, table ? table[upd.column] : null);
    })

    changes.deletes?.forEach((del) => {
      const table = columns ? columns[this.getTableMapKey(del.table, del.schema)] : null;
      del.primaryKeys.forEach((pk) => {
        pk.value = this.deserializeValue(pk.value, table ? table[pk.column] : null);
      })
    })
  }

  private deserializeValue(value: any, col?: ExtendedTableColumn) {
    const transcoder = this.transcoders.find((t) => {
      if (t.deserializeCheckByField && col && col.bksField?.bksType !== 'UNKNOWN') {
        return t.deserializeCheckByField(col.bksField, value);
      }

      return t.deserializeCheckByValue(value)
    })
    return transcoder ? transcoder.deserialize(value, col?.bksField) : value
  }

  protected violatesReadOnly(statements: IdentifyResult[], options: PluginExecuteOptions & any = {}) {
    return !isAllowedReadOnlyQuery(statements, this.readOnlyMode || options.forceReadOnly) && !options.overrideReadonly
  }

  protected identifyCommands(queryText: string, identifyOptions: Partial<Options> = {}): IdentifyResult[] {
    const { queries: commands, error } = safelyIdentify(queryText, { dialect: this.dialect, ...identifyOptions });

    if (error) {
      log.error('Was not able to properly identify query: ', error.message);
    }

    return commands;
  }

  protected readOnlyCheck(q: string, options: any): IdentifyResult[] {
    const { queries: statements, error } = safelyIdentify(q, { dialect: this.dialect });

    if (error) {
      log.warn('Was not able to correctly identify query: ', error.message);
    }

    if (this.violatesReadOnly(statements, options)) {
      throw new Error(errorMessages.readOnly);
    }
    return statements
  }

  async driverExecuteSingle(q: string, options: PluginExecuteOptions & Record<string, any> = {}): Promise<RawResultType> {
    const statements = this.readOnlyCheck(q, options);
    const logOptions: QueryLogOptions = { options, status: 'completed'}
    // force rawExecuteQuery to return a single result
    options['multiple'] = false
    options['statements'] = statements
    try {
        const result = await this.rawExecuteQuery(q, options) as RawResultType
        return _.isArray(result) ? result[0] : result
    } catch (ex) {
        // if (!await this.checkIsConnected()) {
        //   try {
        //     await this.connect();
        //   } catch (_e) {
        //     // may need better error message
        //     this.connErrHandler('It seems we have lost the connection to the database.');
        //     return;
        //   }
        //   const result = await this.rawExecuteQuery(q, options) as RawResultType;
        //   return _.isArray(result) ? result[0] : result
        // }

        logOptions.status = 'failed'
        logOptions.error = ex.message
        throw ex;
    } finally {
        this.contextProvider.logQuery(q, logOptions, this.contextProvider.getExecutionContext())
    }
  }

  async driverExecuteMultiple(q: string, options: any = {}): Promise<RawResultType[]> {
    const statements = this.readOnlyCheck(q, options)
    const logOptions: QueryLogOptions = { options, status: 'completed' }
    // force rawExecuteQuery to return an array
    options['multiple'] = true;
    options['statements'] = statements
    try {
      const result = await this.rawExecuteQuery(q, options) as RawResultType[]
      return result
    } catch (ex) {
      // if (!await this.checkIsConnected()) {
      //   try {
      //     await this.connect();
      //   } catch (_e) {
      //     // may need better error message
      //     this.connErrHandler('It seems we have lost the connection to the database.');
      //     return;
      //   }
      //   const result = await this.rawExecuteQuery(q, options) as RawResultType;
      //   return _.isArray(result) ? result[0] : result
      // }
      logOptions.status = 'failed'
      logOptions.error = ex.message
      throw ex;
    } finally {
      this.contextProvider.logQuery(q, logOptions, this.contextProvider.getExecutionContext())
    }
  }

  async getFilteredDataCount(table: string, schema: string | null, filter: string ): Promise<string> {
    if (!this.knex) {
      return ''
    }

    try {
      const query = await this.knex(schema ? `${schema}.${table}` : table)
        .count('*')
        .whereRaw(filter)
        .toString()

      const { rows } = await this.driverExecuteSingle(query)
      const [dataCount] = rows
      const [countKey] = Object.keys(dataCount)

      return dataCount[countKey]
    } catch (err) {
      log.error(err)
      return ''
    }
  }

  async getQueryForFilter(filter: TableFilter): Promise<string> {
    if (!this.knex) {
      log.warn("No knex instance found. Cannot get query for filter.");
      return ""
    }

    let queryBuilder: Knex.QueryBuilder;

    if (filter.type == 'is') {
      queryBuilder = this.knex.whereNull(filter.field);
    } else if (filter.type == 'is not') {
      queryBuilder = this.knex.whereNotNull(filter.field);
    } else {
      queryBuilder = this.knex.where(filter.field, filter.type, filter.value);
    }

    const query = queryBuilder.toString();
    return query.slice(query.indexOf("where") + "where".length).trim();
  }

  // Manual transaction management
  async reserveConnection(_tabId: number): Promise<void> {}
  async releaseConnection(_tabId: number): Promise<void> {}
  async startTransaction(_tabId: number): Promise<void> {}
  async commitTransaction(_tabId: number): Promise<void> {}
  async rollbackTransaction(_tabId: number): Promise<void> {}

  /** @throws Will throw if the `tabId` is already reserved */
  protected throwIfHasConnection(tabId: number) {
    if (this.reservedConnections.has(tabId)) {
      throw new Error("Tab has already reserved a connection from the pool");
    }
  }

  protected pushConnection(tabId: number, conn: Conn) {
    this.reservedConnections.set(tabId, conn);
  }

  protected popConnection(tabId: number): Conn {
    if (!this.reservedConnections.has(tabId)) {
      return null
    }

    const conn = this.reservedConnections.get(tabId);
    this.reservedConnections.delete(tabId);
    return conn;
  }

  protected peekConnection(tabId: number): Conn {
    if (!this.reservedConnections.has(tabId)) {
      throw new Error("Could not retrieve reserved connection, please report this issue on our GitHub.");
    }
    return this.reservedConnections.get(tabId);
  }

  private async fetchTableMetadata(command: IdentifyResult): Promise<TableMetadata[]> {
    const hasTopLevelWildcard = command.columns.some((c) => c.isWildcard && !c.table && !c.schema);
    const wildcards = command.columns.filter((c) => c.isWildcard && !!c.table);
    return await Promise.all(command.tables.map(async (table) => {
      const pks = await this.getPrimaryKeys(table.name, table.schema);
      const columns = await this.listTableColumns(table.name, table.schema);
      let isEditable = false;
      if (pks?.length) {
        const hasTableWildcard = wildcards.some((w) => this.matchesTable(w, table));
        if (hasTopLevelWildcard || hasTableWildcard) {
          isEditable = true;
        } else {
          const allPks = pks.every((pk) => {
            return command.columns.some((col) => {
              return col.name === pk.columnName &&
                ((command.tables.length === 1 && !col.table) ||
                  this.matchesTable(col, table))
            })
          });
          isEditable = allPks;
        }
      }

      return {
        ...table,
        pks,
        columns,
        isEditable
      }
    }))
  }

  private matchesTable(column: ColumnReference, table: TableReference) {
    if ((!!table.alias && table.alias === column.table) ||
        (!table.alias && table.name === column.table)) {
      if (column.schema === table.schema || !column.schema || !table.schema) {
        return true;
      }
    }

    return false;
  }

  private expandWildcards(commandColumns: ColumnReference[], tableData: TableMetadata[]): ColumnReference[] {
    const columns: ColumnReference[] = [];

    commandColumns.forEach((c) => {
      // handle wildcard
      if (c.isWildcard) {
        // top level wildcard (SELECT * FROM table)
        if (!c.table && !c.schema) {
          tableData.forEach((t) => {
            t.columns.forEach((col) => {
              columns.push({
                name: col.columnName,
                table: col.tableName,
                schema: col.schemaName,
                isWildcard: false
              });
            });
          });
        } else {
          const table = tableData.find((t) => this.matchesTable(c, t));
          if (table && table.columns) {
            table.columns.forEach((col) => {
              columns.push({
                name: col.columnName,
                table: c.table,
                schema: c.schema,
                isWildcard: false
              });
            });
          }
        }
      } else {
        columns.push(c);
      }
    });

    return columns;
  }
}
