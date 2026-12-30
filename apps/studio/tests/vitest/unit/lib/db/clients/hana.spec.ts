import { describe, it, expect, vi } from 'vitest';
import knexlib from 'knex';
import iconv from 'iconv-lite';
import { HanaData } from '@shared/lib/dialects/hana';
import { dialectFor, DialectTitles, FormatterDialect, isUltimateDialect } from '@shared/lib/dialects/models';
import { getDialectData } from '@shared/lib/dialects';
import { HanaChangeBuilder } from '@shared/lib/sql/change_builder/HanaChangeBuilder';
import Client_Hana from '@shared/lib/knex-hana';
import { SqlGenerator } from '@shared/lib/sql/SqlGenerator';
import { isUltimateType } from '@/common/interfaces/IConnection';
import { DatabaseElement, HanaAuthType, IDbConnectionServerConfig } from '@/lib/db/types';
import { HanaOptionsEncryptTransformer } from '@/common/appdb/transformers/Transformers';
import { SavedConnection } from '@/common/appdb/models/saved_connection';
import { EventEmitter } from 'events';
import {
  buildHdbClientOptions,
  decodeTextLob,
  HanaPool,
  HanaTypeCode,
  normalizeRowValues,
  normalizeRowsAffected,
  patchHdbClient,
} from '@/lib/db/clients/hana/HanaPool';
import {
  buildHanaSelectTopQuery,
  formatHanaColumnType,
  HanaClient,
  parseSchemaFilterList,
  stripHanaTrailingSemicolon,
} from '@/lib/db/clients/hana';

function makeServerConfig(overrides: Partial<IDbConnectionServerConfig> = {}): IDbConnectionServerConfig {
  return {
    client: 'hana',
    host: 'hana.example.internal',
    port: 30015,
    domain: null,
    socketPath: null,
    socketPathEnabled: false,
    user: 'DBUSER',
    osUser: 'tester',
    password: 'secret',
    ssh: null,
    sslCaFile: null,
    sslCertFile: null,
    sslKeyFile: null,
    sslRejectUnauthorized: true,
    ssl: false,
    readOnlyMode: false,
    ...overrides,
  };
}

describe('SAP HANA dialect and registration', () => {
  it('registers hana dialect metadata, title, formatter, and community tier', () => {
    expect(dialectFor('hana')).toBe('hana');
    expect(DialectTitles.hana).toBe('SAP HANA');
    expect(FormatterDialect('hana')).toBe('sql');
    expect(isUltimateDialect('hana')).toBe(false);
    expect(isUltimateType('hana')).toBe(false);
    expect(getDialectData('hana')).toBe(HanaData);
    expect(HanaData.constraintActions).toEqual(['RESTRICT', 'CASCADE', 'SET NULL', 'SET DEFAULT']);
  });

  it('quotes and unquotes identifiers including ABAP namespaces and embedded quotes', () => {
    expect(HanaData.wrapIdentifier('/POSDW/TLOGF')).toBe('"/POSDW/TLOGF"');
    expect(HanaData.wrapIdentifier('col"name')).toBe('"col""name"');
    expect(HanaData.wrapIdentifier('*')).toBe('*');
    expect(HanaData.unwrapIdentifier('"/POSDW/TLOGF"')).toBe('/POSDW/TLOGF');
    expect(HanaData.unwrapIdentifier('"col""name"')).toBe('col"name');
  });

  it('parses hana://, hanas://, hdbsql://, and hdbsqls:// connection URLs', () => {
    const plain = new SavedConnection();
    expect(plain.parse('hana://ANALYST:pw123@hana.local:30013/TENANT1')).toBe(true);
    expect(plain.connectionType).toBe('hana');
    expect(plain.host).toBe('hana.local');
    expect(plain.port).toBe(30013);
    expect(plain.username).toBe('ANALYST');
    expect(plain.password).toBe('pw123');
    expect(plain.defaultDatabase).toBe('TENANT1');
    expect(plain.ssl).toBe(false);

    const cloud = new SavedConnection();
    expect(cloud.parse('hanas://CLOUDUSER:pw@abc.hana.eu10.hanacloud.ondemand.com:443')).toBe(true);
    expect(cloud.connectionType).toBe('hana');
    expect(cloud.ssl).toBe(true);
    expect(cloud.port).toBe(443);

    const hdbsqls = new SavedConnection();
    expect(hdbsqls.parse('hdbsqls://U:P@host.example:30015')).toBe(true);
    expect(hdbsqls.connectionType).toBe('hana');
    expect(hdbsqls.ssl).toBe(true);
  });

  it('encrypts and decrypts sensitive hanaOptions fields', () => {
    const transformer = new HanaOptionsEncryptTransformer('test-encryption-key-1234567890');
    const original = {
      authType: HanaAuthType.JWT,
      token: 'eyJhbGciOiJSUzI1NiJ9.payload.sig',
      assertion: '<Assertion>xml</Assertion>',
      x509Cert: '-----BEGIN CERTIFICATE-----\nABC\n-----END CERTIFICATE-----',
      x509KeyPassword: 'key-pass',
      schemaFilter: 'SALES, FINANCE',
    };
    const encrypted = transformer.to(original);
    expect(encrypted.token).not.toBe(original.token);
    expect(encrypted.assertion).not.toBe(original.assertion);
    expect(encrypted.x509Cert).not.toBe(original.x509Cert);
    expect(encrypted.x509KeyPassword).not.toBe(original.x509KeyPassword);
    expect(encrypted.schemaFilter).toBe('SALES, FINANCE');

    const decrypted = transformer.from({ ...encrypted });
    expect(decrypted).toEqual(original);
  });
});

describe('HanaChangeBuilder', () => {
  const existingColumns = [
    {
      ordinalPosition: 1,
      tableName: 'ORDERS',
      schemaName: 'SALES',
      columnName: 'ID',
      dataType: 'BIGINT',
      nullable: false,
      bksField: { name: 'ID', bksType: 'INTEGER' as const },
    },
    {
      ordinalPosition: 2,
      tableName: 'ORDERS',
      schemaName: 'SALES',
      columnName: 'NOTE',
      dataType: 'NVARCHAR(100)',
      nullable: true,
      defaultValue: "'pending'",
      bksField: { name: 'NOTE', bksType: 'UNKNOWN' as const },
    },
  ];

  it('generates valid SAP HANA ADD, DROP, ALTER (preserving type & DEFAULT NULL), RENAME COLUMN, and COMMENT SQL', () => {
    const builder = new HanaChangeBuilder('ORDERS', 'SALES', existingColumns);
    const sql = builder.alterTable({
      table: 'ORDERS',
      schema: 'SALES',
      adds: [
        { columnName: 'STATUS', dataType: 'NVARCHAR(32)', nullable: false, defaultValue: "'NEW'", comment: 'Order status' },
      ],
      drops: ['LEGACY_COL'],
      alterations: [
        { changeType: 'defaultValue', columnName: 'NOTE', newValue: null },
        { changeType: 'nullable', columnName: 'NOTE', newValue: false },
        { changeType: 'columnName', columnName: 'NOTE', newValue: 'REMARKS' },
        { changeType: 'comment', columnName: 'ID', newValue: 'Primary key' },
      ],
    });

    expect(sql).toContain(`ALTER TABLE "SALES"."ORDERS" ADD ("STATUS" NVARCHAR(32) DEFAULT 'NEW' NOT NULL COMMENT 'Order status')`);
    expect(sql).toContain(`ALTER TABLE "SALES"."ORDERS" DROP ("LEGACY_COL")`);
    expect(sql).toContain(`ALTER TABLE "SALES"."ORDERS" ALTER ("NOTE" NVARCHAR(100) DEFAULT NULL NOT NULL)`);
    // Must be standalone RENAME COLUMN without ALTER TABLE prepended
    expect(sql).toContain(`RENAME COLUMN "SALES"."ORDERS"."NOTE" TO "REMARKS"`);
    expect(sql).not.toContain(`ALTER TABLE "SALES"."ORDERS" RENAME COLUMN`);
    expect(sql).toContain(`COMMENT ON COLUMN "SALES"."ORDERS"."ID" IS 'Primary key'`);
  });

  it('generates schema-qualified CREATE INDEX and one DROP INDEX per statement', () => {
    const builder = new HanaChangeBuilder('ORDERS', 'SALES', existingColumns);
    expect(
      builder.createIndexes([
        { name: 'IDX_ORDERS_NOTE', unique: true, columns: [{ name: 'NOTE', order: 'DESC' }] },
      ])
    ).toBe(`CREATE UNIQUE INDEX "SALES"."IDX_ORDERS_NOTE" ON "SALES"."ORDERS" ("NOTE" DESC)`);

    expect(
      builder.dropIndexes([{ name: 'IDX_1' }, { name: 'IDX_2' }])
    ).toBe(`DROP INDEX "SALES"."IDX_1";DROP INDEX "SALES"."IDX_2"`);
  });
});

describe('Client_Hana Knex & SqlGenerator', () => {
  const knex = knexlib({ client: Client_Hana as any });

  it('builds CREATE COLUMN TABLE with identity columns and primary key via SqlGenerator', () => {
    const gen = new SqlGenerator('hana', { dbConfig: { client: 'hana' }, dbName: 'SALES' });
    const sql = gen.buildSql({
      name: 'ITEMS',
      schema: 'SALES',
      columns: [
        { columnName: 'ID', dataType: 'autoincrement', primaryKey: true, nullable: false },
        { columnName: 'NAME', dataType: 'NVARCHAR(120)', nullable: false },
      ],
    });
    expect(sql.toLowerCase()).toContain('create column table "sales"."items"');
    expect(sql.toLowerCase()).toContain('generated by default as identity');
    expect(sql.toLowerCase()).toContain('primary key ("id")');
  });

  it('compiles multi-row inserts with SELECT ... FROM DUMMY UNION ALL and hex binary bindings', () => {
    const multi = knex('SALES.ITEMS')
      .insert([
        { ID: 1, PAYLOAD: Buffer.from([0xde, 0xad]) },
        { ID: 2, PAYLOAD: Buffer.from([0xbe, 0xef]) },
      ])
      .toQuery();
    expect(multi).toContain('from dummy union all select');
    expect(multi).toContain("HEXTOBIN('dead')");
    expect(multi).toContain("HEXTOBIN('beef')");
  });

  it('omits OFFSET when LIMIT is absent in Knex queries', () => {
    expect(knex('T').offset(10).toQuery().toLowerCase()).not.toContain('offset');
    expect(knex('T').limit(25).offset(10).toQuery().toLowerCase()).toContain('limit 25 offset 10');
  });
});

describe('HanaPool helpers', () => {
  it('omits TLS keys when SSL is disabled so hdb does not force TLS', () => {
    const { hdbOptions, useCesu8, fetchSize } = buildHdbClientOptions(
      makeServerConfig({ ssl: false, port: 30015 }),
      '',
      { connectionTimeout: 30000, fetchSize: 10000, packetSizeLimit: 1048576 }
    );
    expect(useCesu8).toBe(true);
    expect(fetchSize).toBe(10000);
    expect('ca' in hdbOptions).toBe(false);
    expect('cert' in hdbOptions).toBe(false);
    expect('key' in hdbOptions).toBe(false);
    expect('useTLS' in hdbOptions).toBe(false);
    expect('databaseName' in hdbOptions).toBe(false);
    expect(hdbOptions.dataFormatSupport).toBe(9);
    expect(hdbOptions.vectorOutputType).toBe('Array');
    expect(hdbOptions.ignoreDefaultLobType).toBe(true);
    expect(hdbOptions.compress).toBe(true);
    expect(hdbOptions['SESSIONVARIABLE:APPLICATION']).toBe('Beekeeper Studio');
  });

  it('enables TLS automatically on port 443 and respects MDC databaseName, SSH tunnel, and auth modes', () => {
    const cloud = buildHdbClientOptions(
      makeServerConfig({
        port: 443,
        ssl: false,
        hanaOptions: { authType: HanaAuthType.JWT, token: 'jwt-abc', compress: false, disableCesu8: true, fetchSize: 99999 },
      }),
      null,
      { connectionTimeout: 15000, fetchSize: 10000, packetSizeLimit: 1048576 }
    );
    expect(cloud.hdbOptions.useTLS).toBe(true);
    expect(cloud.hdbOptions.rejectUnauthorized).toBe(true);
    expect(cloud.hdbOptions.token).toBe('jwt-abc');
    expect(cloud.hdbOptions.compress).toBe(false);
    expect(cloud.hdbOptions.useCesu8).toBe(false);
    expect(cloud.fetchSize).toBe(32767);

    // On-premise SSL without cert files trusts self-signed HANA certs (Beekeeper CommonSsl convention)
    const onPremSsl = buildHdbClientOptions(
      makeServerConfig({ port: 30241, ssl: true, sslRejectUnauthorized: true }),
      null,
      { connectionTimeout: 15000, fetchSize: 10000, packetSizeLimit: 1048576 }
    );
    expect(onPremSsl.hdbOptions.useTLS).toBe(true);
    expect(onPremSsl.hdbOptions.rejectUnauthorized).toBe(false);

    const tunneled = buildHdbClientOptions(
      makeServerConfig({
        host: '10.0.0.5',
        port: 30013,
        localHost: '127.0.0.1',
        localPort: 54321,
      }),
      'TENANT_A',
      { connectionTimeout: 15000, fetchSize: 5000, packetSizeLimit: 1048576 },
      true
    );
    expect(tunneled.hdbOptions.host).toBe('127.0.0.1');
    expect(tunneled.hdbOptions.port).toBe(54321);
    expect(tunneled.hdbOptions.databaseName).toBe('TENANT_A');
  });

  it('patches hdb client Result.handle to accept EXPLAIN, COMMIT, ROLLBACK, and SAVEPOINT', () => {
    const origHandle = vi.fn((_err, _reply, cb) => cb(new Error('Invalid or unsupported FunctionCode')));
    const fakeResult = {
      handle: origHandle,
    };
    const fakeClient: any = {
      _createResult: () => fakeResult,
    };
    patchHdbClient(fakeClient);
    const r = fakeClient._createResult({}, {});
    for (const fc of [7, 11, 12, 13]) {
      const cb = vi.fn();
      r.handle(null, { functionCode: fc, rowsAffected: 0 }, cb);
      expect(cb).toHaveBeenCalledWith(null, 0);
    }
    expect(origHandle).not.toHaveBeenCalled();
  });

  it('decodes CESU-8 surrogate pairs in text LOBs while preserving BLOB Buffers', async () => {
    const emojiCesu8 = iconv.encode('Hello 😀', 'cesu8');
    expect(decodeTextLob(emojiCesu8, true)).toBe('Hello 😀');

    const blobBuf = Buffer.from([0x01, 0x02, 0xff]);
    const normalized = await normalizeRowValues(
      [emojiCesu8, blobBuf, null],
      [
        { name: 'TXT', dataType: HanaTypeCode.NCLOB, typeName: 'NCLOB' },
        { name: 'BIN', dataType: HanaTypeCode.BLOB, typeName: 'BLOB' },
        { name: 'EMPTY', dataType: HanaTypeCode.NVARCHAR, typeName: 'NVARCHAR' },
      ],
      true
    );
    expect(normalized[0]).toBe('Hello 😀');
    expect(Buffer.isBuffer(normalized[1])).toBe(true);
    expect(normalized[1]).toEqual(blobBuf);
    expect(normalized[2]).toBeNull();
    expect(normalizeRowsAffected(-2)).toBe(0);
    expect(normalizeRowsAffected([1, 2, -2])).toBe(3);
  });

  it('keeps prepared statement alive until ResultSet streaming and close complete before dropping', async () => {
    const events: string[] = [];
    const pool = new HanaPool(makeServerConfig(), '', {
      maxConnections: 2,
      connectionTimeout: 5000,
      idleTimeout: 60000,
      fetchSize: 100,
      packetSizeLimit: 1048576,
    });

    const mockStream = Object.assign(new EventEmitter(), {
      pause: () => events.push('stream.pause'),
      resume: () => {
        events.push('stream.resume');
      },
    });
    const mockResultSet = {
      closed: false,
      metadata: [{ columnDisplayName: 'VAL', dataType: HanaTypeCode.INT }],
      createArrayStream: () => {
        events.push('rs.createArrayStream');
        queueMicrotask(() => {
          events.push('rs.emitData');
          mockStream.emit('data', [[1], [2]]);
          queueMicrotask(() => {
            events.push('rs.emitEnd');
            mockStream.emit('end');
          });
        });
        return mockStream;
      },
      close: (cb: () => void) => {
        mockResultSet.closed = true;
        events.push('rs.close');
        cb();
      },
    };
    const mockStatement = {
      droped: false,
      execute: (_params: any[], _opts: any, cb: (err: any, rs: any) => void) => {
        events.push('stmt.execute');
        cb(null, mockResultSet);
      },
      drop: (cb: () => void) => {
        mockStatement.droped = true;
        events.push('stmt.drop');
        cb();
      },
    };
    const fakeConn: any = {
      client: {
        prepare: (_sql: string, cb: (err: any, stmt: any) => void) => {
          events.push('client.prepare');
          cb(null, mockStatement);
        },
      },
      inUse: true,
      lastUsedAt: Date.now(),
      destroyed: false,
      handshake: {},
    };

    try {
      const result = await pool.executeOnConnection(fakeConn, 'SELECT ? FROM DUMMY', [1]);
      expect(result.rows).toEqual([[1], [2]]);
      expect(events.indexOf('rs.close')).toBeGreaterThan(events.indexOf('rs.emitEnd'));
      expect(events.indexOf('stmt.drop')).toBeGreaterThan(events.indexOf('rs.close'));
    } finally {
      await pool.drain();
    }
  });
});

describe('HanaClient SQL builders and mocked execution', () => {
  it('builds safe selectTop SQL with BINTOHEX for binary columns and guards invalid filter ops', () => {
    const { query, params } = buildHanaSelectTopQuery(
      '/POSDW/TLOGF',
      50,
      100,
      [{ field: 'ROWKEY', dir: 'DESC' }],
      [
        { field: 'RAW_ID', type: '=', value: 'ABCD' },
        { field: 'STORE', type: 'in', value: ['1001', '1002'], op: 'AND' },
      ],
      'SAPABAP1',
      [
        {
          ordinalPosition: 1,
          tableName: '/POSDW/TLOGF',
          columnName: 'RAW_ID',
          dataType: 'VARBINARY(16)',
          bksField: { name: 'RAW_ID', bksType: 'BINARY' },
        },
      ]
    );
    expect(query).toContain('FROM "SAPABAP1"."/POSDW/TLOGF"');
    expect(query).toContain('BINTOHEX("RAW_ID") = ?');
    expect(query).toContain('"STORE" IN (?, ?)');
    expect(query).toContain('ORDER BY "ROWKEY" DESC');
    expect(query).toContain('LIMIT 100 OFFSET 50');
    expect(params).toEqual(['ABCD', '1001', '1002']);

    expect(() =>
      buildHanaSelectTopQuery('T', 0, 10, [], [{ field: 'A', type: '1=1; DROP TABLE T --', value: 'x' }], 'S')
    ).toThrow(/Unsupported SAP HANA filter operator/);

    // Never emits OFFSET without LIMIT
    const noLimit = buildHanaSelectTopQuery('T', 20, null, [], [], 'S');
    expect(noLimit.query).not.toContain('OFFSET');
  });

  it('strips trailing semicolons from normal SQL while preserving DO BEGIN ... END;', () => {
    expect(stripHanaTrailingSemicolon('SELECT 1 FROM DUMMY;  ')).toBe('SELECT 1 FROM DUMMY');
    expect(stripHanaTrailingSemicolon('DO BEGIN SELECT 1 FROM DUMMY; END;')).toBe('DO BEGIN SELECT 1 FROM DUMMY; END;');
    expect(parseSchemaFilterList(' SALES, , FINANCE ')).toEqual(['SALES', 'FINANCE']);
    expect(formatHanaColumnType('DECIMAL', 18, 2)).toBe('DECIMAL(18, 2)');
    expect(formatHanaColumnType('NVARCHAR', 100, 0)).toBe('NVARCHAR(100)');
    expect(formatHanaColumnType('TIMESTAMP', 27, 7)).toBe('TIMESTAMP');
  });

  it('enforces read-only mode, preserves duplicate column names, and handles view columns & DDL fallback', async () => {
    const client = new HanaClient(
      { config: makeServerConfig({ readOnlyMode: true }), db: {} } as any,
      { database: '', connected: true, connecting: false, namespace: '' }
    );
    client._defaultSchema = 'APP';

    const mockExec = vi.fn(async (_conn: any, sql: string) => {
      if (sql.includes('SYS.TABLE_COLUMNS')) {
        return { columns: [], rows: [], affectedRows: 0 };
      }
      if (sql.includes('SYS.VIEW_COLUMNS')) {
        return {
          columns: [
            { name: 'SCHEMA_NAME', dataType: HanaTypeCode.NVARCHAR, typeName: 'NVARCHAR' },
            { name: 'TABLE_NAME', dataType: HanaTypeCode.NVARCHAR, typeName: 'NVARCHAR' },
            { name: 'COLUMN_NAME', dataType: HanaTypeCode.NVARCHAR, typeName: 'NVARCHAR' },
            { name: 'DATA_TYPE_NAME', dataType: HanaTypeCode.NVARCHAR, typeName: 'NVARCHAR' },
            { name: 'LENGTH', dataType: HanaTypeCode.INT, typeName: 'INTEGER' },
            { name: 'SCALE', dataType: HanaTypeCode.INT, typeName: 'INTEGER' },
            { name: 'IS_NULLABLE', dataType: HanaTypeCode.NVARCHAR, typeName: 'NVARCHAR' },
            { name: 'DEFAULT_VALUE', dataType: HanaTypeCode.NVARCHAR, typeName: 'NVARCHAR' },
            { name: 'POSITION', dataType: HanaTypeCode.INT, typeName: 'INTEGER' },
            { name: 'COMMENTS', dataType: HanaTypeCode.NVARCHAR, typeName: 'NVARCHAR' },
            { name: 'GENERATION_TYPE', dataType: HanaTypeCode.NVARCHAR, typeName: 'NVARCHAR' },
          ],
          rows: [['APP', 'V_SALES', 'AMOUNT', 'DECIMAL', 15, 2, 'FALSE', null, 1, 'Net sales', null]],
          affectedRows: 0,
        };
      }
      if (sql.includes('GET_OBJECT_DEFINITION')) {
        const err: any = new Error('insufficient privilege');
        err.code = 258;
        throw err;
      }
      if (sql.includes('SYS.CONSTRAINTS')) {
        return {
          columns: [
            { name: 'COLUMN_NAME', dataType: HanaTypeCode.NVARCHAR, typeName: 'NVARCHAR' },
            { name: 'POSITION', dataType: HanaTypeCode.INT, typeName: 'INTEGER' },
          ],
          rows: [['AMOUNT', 1]],
          affectedRows: 0,
        };
      }
      return {
        columns: [
          { name: 'ID', dataType: HanaTypeCode.INT, typeName: 'INTEGER' },
          { name: 'ID', dataType: HanaTypeCode.INT, typeName: 'INTEGER' },
        ],
        rows: [[1, 2]],
        affectedRows: 0,
      };
    });

    client.pool = {
      useCesu8: true,
      lastHandshake: { systemId: 'HDB' },
      withConnection: async (fn: any) => await fn({ client: {}, destroyed: false }),
      executeOnConnection: mockExec,
    } as any;

    // Duplicate column names across JOINs remain distinct via c0/c1 field IDs
    const [res] = await client.executeQuery('SELECT a.ID, b.ID FROM T1 a JOIN T2 b ON a.ID = b.ID');
    expect(res.fields.map((f) => f.id)).toEqual(['c0', 'c1']);
    expect(res.fields.map((f) => f.name)).toEqual(['ID', 'ID']);
    expect(res.rows).toEqual([{ c0: 1, c1: 2 }]);

    // Writes are blocked in read-only mode
    await expect(client.executeQuery('DELETE FROM T1')).rejects.toThrow(/read-only/i);

    // Unfiltered listTableColumns returns [] (S/4HANA guard)
    expect(await client.listTableColumns()).toEqual([]);

    // View columns fall back cleanly to SYS.VIEW_COLUMNS
    const viewCols = await client.listTableColumns('V_SALES', 'APP');
    expect(viewCols).toHaveLength(1);
    expect(viewCols[0].columnName).toBe('AMOUNT');
    expect(viewCols[0].dataType).toBe('DECIMAL(15, 2)');

    // getTableCreateScript falls back to synthesized DDL on SQL 258 even in read-only mode
    const ddl = await client.getTableCreateScript('/POSDW/TLOGF', 'APP');
    expect(ddl).toContain('CREATE COLUMN TABLE "APP"."/POSDW/TLOGF"');
    expect(ddl).toContain('PRIMARY KEY ("AMOUNT")');

    // Rename table qualifies both source and target schema
    expect(await client.setElementNameSql('OLD_T', 'NEW_T', DatabaseElement.TABLE, 'APP')).toBe(
      'RENAME TABLE "APP"."OLD_T" TO "APP"."NEW_T";'
    );
    expect(await client.duplicateTableSql('SRC', 'DST', 'APP')).toBe(
      'CREATE TABLE "APP"."DST" LIKE "APP"."SRC" WITH DATA'
    );
  });
});
