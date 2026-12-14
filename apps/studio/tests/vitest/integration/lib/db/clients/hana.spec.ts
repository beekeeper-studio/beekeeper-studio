import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { HanaClient } from '@/lib/db/clients/hana';
import { IDbConnectionServerConfig } from '@/lib/db/types';

/**
 * Live SAP HANA read-only integration tests.
 * Runs only when HANA_TEST_HOST, HANA_TEST_USER, and HANA_TEST_PASSWORD are set in env.
 * Never executes DDL or DML writes so it is safe against read-only or shared tenants.
 */
const runLive = Boolean(
  process.env.HANA_TEST_HOST &&
  process.env.HANA_TEST_USER &&
  process.env.HANA_TEST_PASSWORD
);

describe.skipIf(!runLive)('SAP HANA live integration (read-only)', () => {
  let client: HanaClient;

  beforeAll(async () => {
    const config: IDbConnectionServerConfig = {
      client: 'hana',
      host: process.env.HANA_TEST_HOST,
      port: Number(process.env.HANA_TEST_PORT || 30015),
      domain: null,
      socketPath: null,
      socketPathEnabled: false,
      user: process.env.HANA_TEST_USER,
      osUser: 'vitest',
      password: process.env.HANA_TEST_PASSWORD,
      ssh: null,
      sslCaFile: process.env.HANA_TEST_SSL_CA || null,
      sslCertFile: null,
      sslKeyFile: null,
      sslRejectUnauthorized: process.env.HANA_TEST_SSL_REJECT_UNAUTHORIZED !== 'false',
      ssl: process.env.HANA_TEST_SSL === 'true',
      readOnlyMode: true,
      hanaOptions: {
        schemaFilter: process.env.HANA_TEST_SCHEMA_FILTER || undefined,
        compress: process.env.HANA_TEST_COMPRESS !== 'false',
      },
    };

    client = new HanaClient(
      { config, db: {} } as any,
      {
        database: process.env.HANA_TEST_DATABASE || '',
        connected: false,
        connecting: false,
        namespace: '',
      }
    );
    await client.connect();
  }, 30000);

  afterAll(async () => {
    if (client) {
      await client.disconnect();
    }
  });

  it('connects and reads version, default schema, databases, and schemas', async () => {
    const version = await client.versionString();
    expect(version).toContain('HANA');

    const schema = await client.defaultSchema();
    expect(schema).toBeTruthy();

    const databases = await client.listDatabases();
    expect(databases.length).toBeGreaterThan(0);

    const schemas = await client.listSchemas();
    expect(schemas.length).toBeGreaterThan(0);
  });

  it('executes single, multi-statement, duplicate-column, Unicode CESU-8, and binary queries', async () => {
    const results = await client.executeQuery(`
      SELECT 1 AS "ID", 2 AS "ID", 'Hello 😀' AS "EMOJI", HEXTOBIN('DEADBEEF') AS "BIN" FROM DUMMY;
      SELECT CURRENT_DATE AS "TODAY", CURRENT_TIMESTAMP AS "NOW_TS", TO_BOOLEAN('true') AS "FLAG" FROM DUMMY;
    `);
    expect(results).toHaveLength(2);
    expect(results[0].fields.map((f) => f.id)).toEqual(['c0', 'c1', 'c2', 'c3']);
    expect(results[0].rows[0].c0).toBe(1);
    expect(results[0].rows[0].c1).toBe(2);
    expect(results[0].rows[0].c2).toBe('Hello 😀');
    expect(results[0].rows[0].c3).toBeInstanceOf(Uint8Array);
    expect(results[1].rows[0].c2).toBe(true);
  });

  it('blocks writes in read-only mode', async () => {
    await expect(client.executeQuery('CREATE TABLE "SHOULD_NOT_RUN" ("ID" INT)')).rejects.toThrow(/read-only/i);
  });

  it('handles EXPLAIN PLAN (FunctionCode patch), LOBs, decimals, NULLs, and error recovery', async () => {
    // EXPLAIN PLAN uses FunctionCode 21 (EXPLAIN), which unpatched hdb rejects
    await expect(
      client.executeQuery('EXPLAIN PLAN FOR SELECT 1 AS "X" FROM DUMMY')
    ).resolves.toBeDefined();

    // Rich HANA types: NCLOB (CESU-8), BLOB, DECIMAL, BIGINT, TIME, NULL
    const typeRes = await client.executeQuery(`
      SELECT
        TO_NCLOB('Hello 🚀 HANA') AS "NCLOB_VAL",
        TO_BLOB(HEXTOBIN('CAFEBABE')) AS "BLOB_VAL",
        TO_DECIMAL(12345.67, 10, 2) AS "DEC_VAL",
        TO_BIGINT(9007199254740991) AS "BIG_VAL",
        TO_TIME('14:30:05') AS "TIME_VAL",
        NULL AS "NULL_VAL"
      FROM DUMMY
    `);
    expect(typeRes).toHaveLength(1);
    const row = typeRes[0].rows[0];
    expect(row.c0).toBe('Hello 🚀 HANA');
    expect(row.c1).toBeInstanceOf(Uint8Array);
    expect(Buffer.from(row.c1 as Uint8Array).toString('hex').toUpperCase()).toBe('CAFEBABE');
    expect(String(row.c2)).toBe('12345.67');
    expect(String(row.c3)).toBe('9007199254740991');
    expect(String(row.c4)).toContain('14:30:05');
    expect(row.c5).toBeNull();

    // SQL error must surface cleanly and leave the pooled connection healthy
    await expect(
      client.executeQuery('SELECT * FROM "__BKS_NONEXISTENT_TABLE_99999__"')
    ).rejects.toThrow();

    const recovery = await client.executeQuery('SELECT 42 AS "ALIVE" FROM DUMMY');
    expect(recovery[0].rows[0].c0).toBe(42);
  });

  it('lists tables, views, columns, properties, indexes, DDL, selectTop, and streams rows via HanaCursor', async () => {
    const tables = await client.listTables();
    const views = await client.listViews();
    expect(tables.length + views.length).toBeGreaterThan(0);

    if (tables.length > 0) {
      const sample = tables[0];
      const cols = await client.listTableColumns(sample.name, sample.schema);
      expect(cols.length).toBeGreaterThan(0);

      const page = await client.selectTop(sample.name, 0, 5, [], [], sample.schema);
      expect(page.fields.length).toBeGreaterThan(0);
      expect(page.result.length).toBeLessThanOrEqual(5);

      // Pagination with offset + orderBy
      const firstCol = cols[0].columnName;
      const page2 = await client.selectTop(
        sample.name,
        1,
        2,
        [{ field: firstCol, dir: 'asc' }],
        [],
        sample.schema
      );
      expect(page2.result.length).toBeLessThanOrEqual(2);

      // Properties, indexes, primary keys, length
      const props = await client.getTableProperties(sample.name, sample.schema);
      expect(props).toBeTruthy();
      expect(Array.isArray(props?.indexes)).toBe(true);
      await expect(client.listTableIndexes(sample.name, sample.schema)).resolves.toBeInstanceOf(Array);
      await expect(client.getPrimaryKeys(sample.name, sample.schema)).resolves.toBeInstanceOf(Array);
      await expect(client.getTableLength(sample.name, sample.schema)).resolves.toBeGreaterThanOrEqual(0);

      // DDL via SYS.GET_OBJECT_DEFINITION (works in read-only mode) or synthesized fallback
      const ddl = await client.getTableCreateScript(sample.name, sample.schema);
      expect(ddl.toUpperCase()).toContain('CREATE');

      // selectTopStream via HanaCursor
      const topStream = await client.selectTopStream(sample.name, [], [], 5, sample.schema);
      await topStream.cursor.start();
      const firstChunk = await topStream.cursor.read();
      expect(Array.isArray(firstChunk)).toBe(true);
      await topStream.cursor.close();
    }

    if (views.length > 0) {
      const sampleView = views[0];
      const viewCols = await client.listTableColumns(sampleView.name, sampleView.schema);
      expect(viewCols.length).toBeGreaterThan(0);
      const viewDdl = await client.getViewCreateScript(sampleView.name, sampleView.schema);
      expect(viewDdl.length).toBeGreaterThan(0);
    }

    const stream = await client.queryStream('SELECT 1 AS "A", 2 AS "B" FROM DUMMY', 10);
    await stream.cursor.start();
    const chunk = await stream.cursor.read();
    expect(chunk).toEqual([[1, 2]]);
    await stream.cursor.close();
  });

  const mdcPort = process.env.HANA_TEST_MDC_PORT;
  const mdcDatabase = process.env.HANA_TEST_MDC_DATABASE;
  it.skipIf(!mdcPort || !mdcDatabase)('connects via MDC SystemDB redirect port with databaseName', async () => {
    const mdcConfig: IDbConnectionServerConfig = {
      client: 'hana',
      host: process.env.HANA_TEST_HOST,
      port: Number(mdcPort),
      domain: null,
      socketPath: null,
      socketPathEnabled: false,
      user: process.env.HANA_TEST_USER,
      osUser: 'vitest',
      password: process.env.HANA_TEST_PASSWORD,
      ssh: null,
      sslCaFile: process.env.HANA_TEST_SSL_CA || null,
      sslCertFile: null,
      sslKeyFile: null,
      sslRejectUnauthorized: process.env.HANA_TEST_SSL_REJECT_UNAUTHORIZED !== 'false',
      ssl: process.env.HANA_TEST_SSL === 'true',
      readOnlyMode: true,
      hanaOptions: {
        schemaFilter: process.env.HANA_TEST_SCHEMA_FILTER || undefined,
        compress: false,
      },
    };
    const mdcClient = new HanaClient(
      { config: mdcConfig, db: {} } as any,
      { database: mdcDatabase!, connected: false, connecting: false, namespace: '' }
    );
    try {
      await mdcClient.connect();
      const res = await mdcClient.executeQuery('SELECT DATABASE_NAME FROM SYS.M_DATABASE');
      expect(res[0].rows.length).toBeGreaterThan(0);
    } finally {
      await mdcClient.disconnect();
    }
  }, 30000);
});
