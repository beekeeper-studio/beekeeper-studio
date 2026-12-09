import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from "vitest"
import { GenericContainer, Wait } from 'testcontainers'
import { DBTestUtil, dbtimeout } from '@tests/lib/db'
import { runCommonTests, runReadOnlyTests } from './all'
import { runSchemaFilterTests } from './schemaFilter'
import { DatabaseElement, IDbConnectionServerConfig } from '@/lib/db/types'
import { IDbConnectionServer } from '@/lib/db/backendTypes'
import { SQLServerClient } from '@/lib/db/clients/sqlserver'
import { SavedConnection } from '@/common/appdb/models/saved_connection'
import fs from 'fs';
import path from 'path';
import { runSshTests } from './ssh/commonSshTests';

// SQL Server testing policy:
// We test against SQL Server until it leaves mainstream support
//

const TEST_VERSIONS = [
  // In July 2024 Microsoft released images that moved the bin location of sqlcmd:
  // https://github.com/elastic/apm-agent-nodejs/issues/4147
  // Microsoft's response to this:
  // https://github.com/microsoft/mssql-docker/issues/892#issuecomment-2249029917
  // FIXME 2022-latest has a breaking change. We'll use the previous build
  // 2017 crashes. I don't know why
  // { version: '2017-CU31-GDR2-ubuntu-18.04', readonly: false },
  // { version: '2017-CU30-ubuntu-18.04', readonly: true },

  // FYI - this might break when mssql-tools upgrades to version 19, as it affects the path
  // of sqlcmd
  { version: '2019-latest', readonly: false },
  { version: '2019-latest', readonly: true },
  { version: '2022-latest', readonly: false },
  { version: '2022-latest', readonly: true },

]

function testWith(dockerTag: string, readonly: boolean) {
  describe(`SQL Server [${dockerTag}] - read-only mode? ${readonly}`, () => {
    vi.setConfig({ testTimeout: dbtimeout, hookTimeout: dbtimeout })

    const sqlCmdPath = dockerTag.includes('CU') ? '/opt/mssql-tools' : '/opt/mssql-tools18'

    let container;
    let util
    // const sleep = (delay) => new Promise((resolve) => setTimeout(resolve, delay))

    const getUtil = () => util

    beforeAll(async () => {

      container = await new GenericContainer(`mcr.microsoft.com/mssql/server:${dockerTag}`)
        // .withResourcesQuota({ memory: 2, cpu: 1 })
        .withEnvironment({
          "MSSQL_PID": "Express",
          "SA_PASSWORD": "Example*1",
          "MSSQL_SA_PASSWORD": "Example*1",
          "ACCEPT_EULA": "Y"
        })
        .withExposedPorts(1433)
        .withWaitStrategy(Wait.forLogMessage("SQL Server is now ready for client connections."))
        .withStartupTimeout(dbtimeout)
        .start()

      const config = {
        client: 'sqlserver',
        host: container.getHost(),
        port: container.getMappedPort(1433),
        user: 'sa',
        password: 'Example*1',
        trustServerCertificate: true,
        readOnlyMode: readonly
      } as IDbConnectionServerConfig

      // Create a test database (tempdb doesn't support READ_COMMITTED_SNAPSHOT)
      const testDbName = 'beekeeper_test_db'

      // Connect to master to create the test database
      const masterUtil = new DBTestUtil(config, "master", { defaultSchema: 'dbo', dialect: 'sqlserver'})
      await masterUtil.connection.connect()

      try {
        await masterUtil.knex.schema.raw(`DROP DATABASE ${testDbName}`)
      } catch (e) {
        // Database might not exist, ignore
      }

      await masterUtil.knex.schema.raw(`CREATE DATABASE ${testDbName}`)

      // Enable READ_COMMITTED_SNAPSHOT isolation to prevent readers from being blocked by writers
      // This allows transaction isolation tests to work properly
      await masterUtil.knex.schema.raw(`ALTER DATABASE ${testDbName} SET READ_COMMITTED_SNAPSHOT ON`)

      await masterUtil.disconnect()

      // Now connect to the test database
      util = new DBTestUtil(config, testDbName, { defaultSchema: 'dbo', dialect: 'sqlserver'})
      await util.setupdb()

      await util.knex.schema.raw("CREATE SCHEMA hello")
      await util.knex.schema.raw("CREATE TABLE hello.world(id int, name varchar(255))")
      await util.knex.schema.raw("INSERT INTO hello.world(id, name) VALUES(1, 'spiderman')")
      await util.knex.schema.raw("CREATE TABLE withbits(id int, bitcol bit NOT NULL)");
      await util.knex.schema.raw("CREATE TABLE [my[socks]]](id int, name varchar(20))");
      await util.knex.schema.raw("INSERT INTO [my[socks]]](id, name) VALUES (1, 'blue')");

      // Same names in two schemas, for the schema filter tests
      for (const schema of ['bks_sf_a', 'bks_sf_b']) {
        await util.knex.schema.raw(`CREATE SCHEMA ${schema}`)
        await util.knex.schema.raw(`CREATE TABLE ${schema}.bks_dup_table (id int PRIMARY KEY)`)
        await util.knex.schema.raw(`CREATE VIEW ${schema}.bks_dup_view AS SELECT id FROM ${schema}.bks_dup_table`)
        await util.knex.schema.raw(`CREATE PROCEDURE ${schema}.bks_dup_routine AS SELECT 1`)
      }
    })

    afterAll(async () => {
      const testDbName = 'beekeeper_test_db'
      const config = {
        client: 'sqlserver',
        host: container.getHost(),
        port: container.getMappedPort(1433),
        user: 'sa',
        password: 'Example*1',
        trustServerCertificate: true,
        readOnlyMode: readonly
      } as IDbConnectionServerConfig

      await util.disconnect()

      // Drop the test database
      try {
        const masterUtil = new DBTestUtil(config, "master", { defaultSchema: 'dbo', dialect: 'sqlserver'})
        await masterUtil.connection.connect()
        await masterUtil.knex.schema.raw(`DROP DATABASE ${testDbName}`)
        await masterUtil.disconnect()
      } catch (e) {
        // Ignore errors during cleanup
      }

      if (container) {
        await container.stop()
      }
    })

    describe("Common DB Tests", () => {
      if (readonly) {
        runReadOnlyTests(getUtil)
      } else {
        runCommonTests(getUtil, { dbReadOnlyMode: readonly })
      }
    })

    // The client lists no materialized (indexed) views
    runSchemaFilterTests(getUtil, {
      schemas: ['bks_sf_a', 'bks_sf_b'],
      kinds: ['table', 'view', 'routine'],
    })

    describe("Param tests", () => {
      it("Should be able to handle named (:name) params", async () => {
        await util.paramTest([':param1', ':param2', ':param3']);
      })
    })

    // Regression guard: tedious has defaulted encrypt to true since v16 and every stock
    // SQL Server presents a self-signed certificate, so a form the user only typed host,
    // port, username and password into used to fail certificate validation.
    describe("Stock install defaults", () => {
      it("connects without the certificate checkbox being touched", async () => {
        // Whatever an untouched connection form carries -- notably trustServerCertificate.
        const defaults = new SavedConnection()
        expect(defaults.trustServerCertificate).toBe(true)

        const config = {
          client: 'sqlserver',
          host: container.getHost(),
          port: container.getMappedPort(1433),
          user: 'sa',
          password: 'Example*1',
          trustServerCertificate: defaults.trustServerCertificate,
          readOnlyMode: readonly,
        } as IDbConnectionServerConfig

        // Built directly rather than through DBTestUtil so this cannot disturb the shared
        // ORM connection the rest of the suite runs on.
        const client = new SQLServerClient(
          { db: {}, sshTunnel: null, config } as IDbConnectionServer,
          { database: 'master', connected: false, connecting: false, namespace: null }
        )

        let connected = false
        try {
          await client.connect()
          connected = true
          expect(await client.versionString()).toBeTruthy()
        } finally {
          if (connected) await client.disconnect()
        }
      })
    })

    // tedious reports only the last login error ("Login failed for user"), which hides
    // the reason and reads like a bad password.
    describe("Login rejection", () => {
      it("reports the missing database instead of a bare login failure", async () => {
        const config = {
          client: 'sqlserver',
          host: container.getHost(),
          port: container.getMappedPort(1433),
          user: 'sa',
          password: 'Example*1',
          trustServerCertificate: true,
          readOnlyMode: readonly,
        } as IDbConnectionServerConfig

        const client = new SQLServerClient(
          { db: {}, sshTunnel: null, config } as IDbConnectionServer,
          { database: 'no_such_database', connected: false, connecting: false, namespace: null }
        )

        let message = ''
        try {
          await client.connect()
          await client.disconnect()
        } catch (err) {
          message = err.message
        }

        expect(message).toContain('Cannot open database "no_such_database"')
        expect(message).toContain("Login failed for user 'sa'")
        expect(message).not.toMatch(/SQL Server Browser/i)
        expect(message).toContain('Clear Default Database')
      })

      it("asks for a Default Database when the login's own default database is gone", async () => {
        const admin = new SQLServerClient(
          { db: {}, sshTunnel: null, config: {
            client: 'sqlserver',
            host: container.getHost(),
            port: container.getMappedPort(1433),
            user: 'sa',
            password: 'Example*1',
            trustServerCertificate: true,
          } as IDbConnectionServerConfig } as IDbConnectionServer,
          { database: 'master', connected: false, connecting: false, namespace: null }
        )
        await admin.connect()
        try {
          for (const statement of [
            "IF DB_ID('bks_gone') IS NULL CREATE DATABASE bks_gone",
            "IF SUSER_ID('bks_orphan') IS NULL CREATE LOGIN bks_orphan WITH PASSWORD = 'Example*1', DEFAULT_DATABASE = bks_gone, CHECK_POLICY = OFF",
            "DROP DATABASE bks_gone",
          ]) {
            await admin.driverExecuteSingle(statement)
          }
        } finally {
          await admin.disconnect()
        }

        // Default Database left blank, as on an untouched connection form.
        const client = new SQLServerClient(
          { db: {}, sshTunnel: null, config: {
            client: 'sqlserver',
            host: container.getHost(),
            port: container.getMappedPort(1433),
            user: 'bks_orphan',
            password: 'Example*1',
            trustServerCertificate: true,
            readOnlyMode: readonly,
          } as IDbConnectionServerConfig } as IDbConnectionServer,
          { database: undefined, connected: false, connecting: false, namespace: null }
        )

        let message = ''
        try {
          await client.connect()
          await client.disconnect()
        } catch (err) {
          message = err.message
        }

        expect(message).toContain('Cannot open user default database')
        expect(message).toContain('in Default Database')
        expect(message).not.toMatch(/SQL Server Browser/i)
      })
    })

    describe("Typed BEGIN TRAN (manual-commit query-tab flow)", () => {
      const tabId = 901

      beforeEach(async () => {
        await util.knex.schema.dropTableIfExists("typed_begin_tran")
        await util.knex.schema.createTable("typed_begin_tran", (table) => {
          table.integer("id").primary().notNullable()
          table.specificType("name", "varchar(255)")
        })
      })

      afterEach(async () => {
        await util.connection.releaseConnection(tabId)
        await util.knex.schema.dropTableIfExists("typed_begin_tran")
      })

      it("should run a typed BEGIN TRAN on a freshly reserved connection, then commit", async () => {
        if (readonly) return

        await util.connection.reserveConnection(tabId)

        // The user's own BEGIN TRAN, exactly as the query tab submits it
        const begin = await util.connection.query("BEGIN TRAN", tabId)
        await begin.execute()

        const insert = await util.connection.query(
          "INSERT INTO [dbo].[typed_begin_tran] (id, name) VALUES (1, 'typed begin tran')",
          tabId
        )
        await insert.execute()

        // From outside the transaction (another tab / no reservation) the
        // uncommitted row must not be visible
        const outsideBefore = await util.connection.query("SELECT * FROM [dbo].[typed_begin_tran]")
        const beforeCommit = await outsideBefore.execute()
        expect(beforeCommit[0].rows.length).toBe(0)

        // The Commit button
        await util.connection.commitTransaction(tabId)

        const outsideAfter = await util.connection.query("SELECT * FROM [dbo].[typed_begin_tran]")
        const afterCommit = await outsideAfter.execute()
        expect(afterCommit[0].rows.length).toBe(1)
      })

      it("should run a typed BEGIN TRAN and discard the work via the Rollback button", async () => {
        if (readonly) return

        await util.connection.reserveConnection(tabId)

        const begin = await util.connection.query("BEGIN TRAN", tabId)
        await begin.execute()

        const insert = await util.connection.query(
          "INSERT INTO [dbo].[typed_begin_tran] (id, name) VALUES (2, 'rolled back')",
          tabId
        )
        await insert.execute()

        // The Rollback button
        await util.connection.rollbackTransaction(tabId)

        const outside = await util.connection.query("SELECT * FROM [dbo].[typed_begin_tran]")
        const results = await outside.execute()
        expect(results[0].rows.length).toBe(0)
      })
    })

    describe("queryStream double execution", () => {
      it("should run the supplied query only once across the full stream lifecycle", async () => {
        if (util.connection.readOnlyMode) return
        await util.queryStreamDoubleExecutionTest()
      })
    })

    it("Can select top from table with square brackets in name", async () => {
      const top = await util.connection.selectTop("my[socks]", 0, 1, [{dir: 'ASC', field: 'id'}], [])
      expect(top.result.length).toBe(1)
    })

    describe("Multi schema", () => {
      it("should fetch table properties for a non-dbo schema", async () => {
        await util.connection.getTableProperties('world', 'hello')
      })

      it("should fetch data for a non-dbo schema", async () => {
        const result = await util.connection.selectTop('world', 0, 100, [], [], 'hello')
        expect(result.result.length).toBe(1)
        expect(result.fields.length).toBe(2)
      })

      it("should properly filter foreign keys by schema", async () => {
        // Skip in read-only mode
        if (readonly) return;

        // Create test schemas and tables with separate statements
        await util.knex.raw(`CREATE SCHEMA schema_test_1`);
        await util.knex.raw(`CREATE SCHEMA schema_test_2`);

        await util.knex.raw(`
          CREATE TABLE schema_test_1.parent (
            id INT PRIMARY KEY
          )
        `);

        await util.knex.raw(`
          CREATE TABLE schema_test_2.parent (
            id INT PRIMARY KEY
          )
        `);

        await util.knex.raw(`
          CREATE TABLE schema_test_1.child (
            id INT PRIMARY KEY,
            parent_id INT,
            CONSTRAINT FK_Child_Parent_1 FOREIGN KEY (parent_id) REFERENCES schema_test_1.parent(id)
          )
        `);

        await util.knex.raw(`
          CREATE TABLE schema_test_2.child (
            id INT PRIMARY KEY,
            parent_id INT,
            CONSTRAINT FK_Child_Parent_2 FOREIGN KEY (parent_id) REFERENCES schema_test_2.parent(id)
          )
        `);

        // Get foreign keys from schema_test_1
        const keys1 = await util.connection.getTableKeys('child', 'schema_test_1');

        // Get foreign keys from schema_test_2
        const keys2 = await util.connection.getTableKeys('child', 'schema_test_2');

        // Verify foreign keys from schema_test_1 refer to the correct parent table
        expect(keys1.length).toBe(1);
        expect(keys1[0].fromSchema).toBe('schema_test_1');
        expect(keys1[0].fromTable).toBe('child');
        expect(keys1[0].toSchema).toBe('schema_test_1');
        expect(keys1[0].toTable).toBe('parent');

        // Verify foreign keys from schema_test_2 refer to the correct parent table
        expect(keys2.length).toBe(1);
        expect(keys2[0].fromSchema).toBe('schema_test_2');
        expect(keys2[0].fromTable).toBe('child');
        expect(keys2[0].toSchema).toBe('schema_test_2');
        expect(keys2[0].toTable).toBe('parent');

        // Verify no cross-schema references
        expect(keys1.some(k => k.toSchema === 'schema_test_2')).toBe(false);
        expect(keys2.some(k => k.toSchema === 'schema_test_1')).toBe(false);

        // Clean up created schemas and tables (in reverse order of creation)
        try {
          await util.knex.raw(`DROP TABLE schema_test_1.child`);
          await util.knex.raw(`DROP TABLE schema_test_2.child`);
          await util.knex.raw(`DROP TABLE schema_test_1.parent`);
          await util.knex.raw(`DROP TABLE schema_test_2.parent`);
          await util.knex.raw(`DROP SCHEMA schema_test_1`);
          await util.knex.raw(`DROP SCHEMA schema_test_2`);
        } catch (e) {
          console.warn('Failed to clean up schema test objects:', e);
        }
      })
    })

    // Regression test for #1945 -> cloning with bit fields doesn't work
    it("Should be able to insert with bit fields", async () => {
      if (readonly) return;

      const changes = {
        inserts: [
          {
            table: 'withbits',
            data: [
              {
                id: 1,
                bitcol: 0
              },
              {
                id: 2,
                bitcol: true
              }
            ]
          }
        ]
      };

      await util.connection.applyChanges(changes);

      const results = await util.knex.select().table('withbits');
      expect(results.length).toBe(2);

      const firstResult = { ...results[0] };
      const secondResult = { ...results[1] };

      expect(firstResult).toStrictEqual({
        id: 1,
        bitcol: false
      });

      expect(secondResult).toStrictEqual({
        id: 2,
        bitcol: true
      })
    })

    // Regression test for #5057 -> SQL Server refuses to drop a column that
    // still has a default constraint (Msg 4922), so the constraint has to be
    // dropped first, in the same script.
    describe("Columns with default constraints (#5057)", () => {
      const table = 'drop_default_test'

      const columnNames = async () => {
        const columns = await util.connection.listTableColumns(table, 'dbo')
        return columns.map((c) => c.columnName)
      }

      const defaultConstraints = async () => {
        const result = await util.knex.raw(`
          SELECT c.name AS columnName, dc.definition AS definition
          FROM sys.default_constraints dc
            INNER JOIN sys.columns c
              ON c.object_id = dc.parent_object_id AND c.column_id = dc.parent_column_id
          WHERE dc.parent_object_id = OBJECT_ID('dbo.${table}')
          ORDER BY c.name
        `)
        return result.map((r) => ({ column: r.columnName, definition: r.definition }))
      }

      beforeEach(async () => {
        await util.knex.schema.raw(`DROP TABLE IF EXISTS dbo.${table}`)
        // one named constraint, two system-named ones, and a column without a default
        await util.knex.schema.raw(`
          CREATE TABLE dbo.${table}(
            id int NOT NULL PRIMARY KEY,
            named_default varchar(20) NOT NULL CONSTRAINT DF_drop_default_named DEFAULT 'a',
            auto_default int NOT NULL DEFAULT 1,
            other_default int NULL DEFAULT 2,
            no_default varchar(20) NULL
          )
        `)
      })

      afterAll(async () => {
        await util.knex.schema.raw(`DROP TABLE IF EXISTS dbo.${table}`)
      })

      it("drops a column that has a default constraint", async () => {
        if (readonly) return;

        await util.connection.alterTable({ table, schema: 'dbo', drops: ['named_default'] })

        expect(await columnNames()).toEqual(['id', 'auto_default', 'other_default', 'no_default'])
        expect((await defaultConstraints()).map((c) => c.column)).toEqual(['auto_default', 'other_default'])
      })

      it("drops several columns, with and without default constraints", async () => {
        if (readonly) return;

        await util.connection.alterTable({
          table, schema: 'dbo',
          drops: ['named_default', 'auto_default', 'no_default']
        })

        expect(await columnNames()).toEqual(['id', 'other_default'])
        expect((await defaultConstraints()).map((c) => c.column)).toEqual(['other_default'])
      })

      it("drops a column with a default when no schema is given", async () => {
        if (readonly) return;

        await util.connection.alterTable({ table, drops: ['auto_default'] })

        expect(await columnNames()).toEqual(['id', 'named_default', 'other_default', 'no_default'])
      })

      it("replaces the defaults of several columns in one change", async () => {
        if (readonly) return;

        await util.connection.alterTable({
          table, schema: 'dbo',
          alterations: [
            { columnName: 'auto_default', changeType: 'defaultValue', newValue: '10' },
            { columnName: 'other_default', changeType: 'defaultValue', newValue: '20' },
          ]
        })

        const constraints = await defaultConstraints()
        expect(constraints.map((c) => c.column)).toEqual(['auto_default', 'named_default', 'other_default'])
        expect(constraints.find((c) => c.column === 'auto_default').definition).toBe('((10))')
        expect(constraints.find((c) => c.column === 'other_default').definition).toBe('((20))')
      })

      it("drops one defaulted column while replacing the default of another", async () => {
        if (readonly) return;

        await util.connection.alterTable({
          table, schema: 'dbo',
          drops: ['named_default'],
          alterations: [
            { columnName: 'auto_default', changeType: 'defaultValue', newValue: '10' },
          ]
        })

        expect(await columnNames()).toEqual(['id', 'auto_default', 'other_default', 'no_default'])
        const constraints = await defaultConstraints()
        expect(constraints.map((c) => c.column)).toEqual(['auto_default', 'other_default'])
        expect(constraints.find((c) => c.column === 'auto_default').definition).toBe('((10))')
      })

      // The default constraints are dropped before the columns. If a column
      // then can't be dropped, the whole change has to roll back, otherwise the
      // table is left with its columns but without their defaults.
      describe("when a column can't be dropped", () => {
        const allColumns = ['id', 'named_default', 'auto_default', 'other_default', 'no_default']
        const allDefaults = [
          { column: 'auto_default', definition: '((1))' },
          { column: 'named_default', definition: "('a')" },
          { column: 'other_default', definition: '((2))' },
        ]

        it("keeps every default when an index blocks the drop", async () => {
          if (readonly) return;

          await util.knex.schema.raw(`CREATE INDEX drop_default_idx ON dbo.${table}(auto_default)`)

          // named_default could be dropped on its own, auto_default can't
          await expect(util.connection.alterTable({
            table, schema: 'dbo',
            drops: ['named_default', 'auto_default']
          })).rejects.toThrow()

          expect(await columnNames()).toEqual(allColumns)
          expect(await defaultConstraints()).toEqual(allDefaults)
        })

        it("keeps every default when a foreign key blocks the drop", async () => {
          if (readonly) return;

          await util.knex.schema.raw(`
            ALTER TABLE dbo.${table}
            ADD CONSTRAINT FK_drop_default_self FOREIGN KEY (other_default) REFERENCES dbo.${table}(id)
          `)

          await expect(util.connection.alterTable({
            table, schema: 'dbo',
            drops: ['named_default', 'other_default']
          })).rejects.toThrow()

          expect(await columnNames()).toEqual(allColumns)
          expect(await defaultConstraints()).toEqual(allDefaults)
        })

        it("keeps the old default when replacing it fails alongside a blocked drop", async () => {
          if (readonly) return;

          await util.knex.schema.raw(`CREATE INDEX drop_default_idx ON dbo.${table}(auto_default)`)

          await expect(util.connection.alterTable({
            table, schema: 'dbo',
            drops: ['auto_default'],
            alterations: [
              { columnName: 'other_default', changeType: 'defaultValue', newValue: '20' },
            ]
          })).rejects.toThrow()

          expect(await columnNames()).toEqual(allColumns)
          expect(await defaultConstraints()).toEqual(allDefaults)
        })
      })
    })

    // Regression test for #3722 -> dotted table names fail in sp_helptrigger /
    // sp_spaceused / sp_rename because the schema+table were concatenated as a
    // single quoted string, so SQL Server split on the first dot.
    describe("Dotted table names (#3722)", () => {
      const dottedTable = 'Common.Companies'

      beforeAll(async () => {
        // util.knex is a direct knex connection; it is not affected by
        // Beekeeper's readOnlyMode gate, so we can set up fixtures even when
        // the Beekeeper client is in read-only mode.
        await util.knex.schema.raw(`DROP TABLE IF EXISTS dbo.[${dottedTable}]`)
        await util.knex.schema.raw(
          `CREATE TABLE dbo.[${dottedTable}](id int, company_name varchar(255), fingerprint varchar(32))`
        )
        await util.knex.schema.raw(
          `INSERT INTO dbo.[${dottedTable}](id, company_name, fingerprint) VALUES (1, 'acme', 'dotted-3722')`
        )
      })

      afterAll(async () => {
        try {
          await util.knex.schema.raw(`DROP TABLE IF EXISTS dbo.[${dottedTable}]`)
        } catch (e) {
          // ignore
        }
      })

      it("listTableColumns returns this table's columns (not a mis-split object)", async () => {
        const columns = await util.connection.listTableColumns(dottedTable, 'dbo')
        const names = columns.map((c) => c.columnName).sort()
        expect(names).toEqual(['company_name', 'fingerprint', 'id'])
      })

      it("selectTop returns this table's row for a dotted name", async () => {
        const top = await util.connection.selectTop(
          dottedTable, 0, 10, [{ dir: 'ASC', field: 'id' }], [], 'dbo'
        )
        expect(top.result.length).toBe(1)
        const row = top.result[0]
        expect(row.company_name || row.COMPANY_NAME).toBe('acme')
        expect(row.fingerprint || row.FINGERPRINT).toBe('dotted-3722')
      })

      it("listTableTriggers succeeds for a table name containing a dot", async () => {
        const triggers = await util.connection.listTableTriggers(dottedTable, 'dbo')
        expect(Array.isArray(triggers)).toBe(true)
      })

      it("getTableProperties succeeds for a table name containing a dot", async () => {
        const props = await util.connection.getTableProperties(dottedTable, 'dbo')
        expect(props).toBeDefined()
      })

      it("setElementName renames a table whose name contains a dot", async () => {
        if (readonly) return;

        const source = 'Common.ToRename'
        const renamed = 'Common.Renamed'
        await util.knex.schema.raw(`DROP TABLE IF EXISTS dbo.[${source}]`)
        await util.knex.schema.raw(`DROP TABLE IF EXISTS dbo.[${renamed}]`)
        await util.knex.schema.raw(
          `CREATE TABLE dbo.[${source}](id int, marker_col varchar(16))`
        )
        await util.knex.schema.raw(
          `INSERT INTO dbo.[${source}](id, marker_col) VALUES (42, 'rename-3722')`
        )

        try {
          await util.connection.setElementName(
            source, renamed, DatabaseElement.TABLE, 'dbo'
          )

          const names = (await util.connection.listTables()).map((t) => t.name)
          expect(names).toContain(renamed)
          expect(names).not.toContain(source)

          // Columns and data must survive the rename -> proves sp_rename
          // actually targeted the dotted source table.
          const columns = await util.connection.listTableColumns(renamed, 'dbo')
          const columnNames = columns.map((c) => c.columnName).sort()
          expect(columnNames).toEqual(['id', 'marker_col'])

          const top = await util.connection.selectTop(
            renamed, 0, 10, [{ dir: 'ASC', field: 'id' }], [], 'dbo'
          )
          expect(top.result.length).toBe(1)
          const row = top.result[0]
          expect(row.marker_col || row.MARKER_COL).toBe('rename-3722')
        } finally {
          await util.knex.schema.raw(`DROP TABLE IF EXISTS dbo.[${source}]`)
          await util.knex.schema.raw(`DROP TABLE IF EXISTS dbo.[${renamed}]`)
        }
      })
    })

    // Regression test -> create scripts clashed between objects with the same
    // name in different schemas.
    describe("Same-named objects across schemas", () => {
      beforeAll(async () => {
        await util.knex.schema.raw(`CREATE SCHEMA sales_clash`)
        await util.knex.schema.raw(`CREATE SCHEMA hr_clash`)

        await util.knex.schema.raw(
          `CREATE TABLE sales_clash.records(id int, sale_amount int)`
        )
        await util.knex.schema.raw(
          `CREATE TABLE hr_clash.records(id int, employee_name varchar(255))`
        )

        await util.knex.schema.raw(
          `CREATE VIEW sales_clash.summary AS SELECT sale_amount FROM sales_clash.records`
        )
        await util.knex.schema.raw(
          `CREATE VIEW hr_clash.summary AS SELECT employee_name FROM hr_clash.records`
        )

        await util.knex.schema.raw(
          `CREATE PROCEDURE sales_clash.refresh_proc AS SELECT 'sales_clash_marker' AS marker`
        )
        await util.knex.schema.raw(
          `CREATE PROCEDURE hr_clash.refresh_proc AS SELECT 'hr_clash_marker' AS marker`
        )
      })

      afterAll(async () => {
        try {
          await util.knex.schema.raw(`DROP PROCEDURE sales_clash.refresh_proc`)
          await util.knex.schema.raw(`DROP PROCEDURE hr_clash.refresh_proc`)
          await util.knex.schema.raw(`DROP VIEW sales_clash.summary`)
          await util.knex.schema.raw(`DROP VIEW hr_clash.summary`)
          await util.knex.schema.raw(`DROP TABLE sales_clash.records`)
          await util.knex.schema.raw(`DROP TABLE hr_clash.records`)
          await util.knex.schema.raw(`DROP SCHEMA sales_clash`)
          await util.knex.schema.raw(`DROP SCHEMA hr_clash`)
        } catch (e) {
          console.warn('Failed to clean up cross-schema clash objects:', e)
        }
      })

      it("getTableCreateScript resolves the table in the requested schema", async () => {
        const salesScript = await util.connection.getTableCreateScript('records', 'sales_clash')
        expect(salesScript).toContain('sale_amount')
        expect(salesScript).toContain('sales_clash')
        expect(salesScript).not.toContain('employee_name')

        const hrScript = await util.connection.getTableCreateScript('records', 'hr_clash')
        expect(hrScript).toContain('employee_name')
        expect(hrScript).toContain('hr_clash')
        expect(hrScript).not.toContain('sale_amount')
      })

      it("getViewCreateScript resolves the view in the requested schema", async () => {
        const salesDef = (await util.connection.getViewCreateScript('summary', 'sales_clash')).join('\n')
        expect(salesDef).toContain('sale_amount')
        expect(salesDef).not.toContain('employee_name')

        const hrDef = (await util.connection.getViewCreateScript('summary', 'hr_clash')).join('\n')
        expect(hrDef).toContain('employee_name')
        expect(hrDef).not.toContain('sale_amount')
      })

      it("getRoutineCreateScript resolves the routine in the requested schema", async () => {
        const salesDef = (await util.connection.getRoutineCreateScript('refresh_proc', 'PROCEDURE', 'sales_clash')).join('\n')
        expect(salesDef).toContain('sales_clash_marker')
        expect(salesDef).not.toContain('hr_clash_marker')

        const hrDef = (await util.connection.getRoutineCreateScript('refresh_proc', 'PROCEDURE', 'hr_clash')).join('\n')
        expect(hrDef).toContain('hr_clash_marker')
        expect(hrDef).not.toContain('sales_clash_marker')
      })

      it("getQuerySelectTop qualifies the table with its schema", async () => {
        const salesQuery = await util.connection.getQuerySelectTop('records', 10, 'sales_clash')
        expect(salesQuery).toContain('sales_clash')
        expect(salesQuery).toContain('records')

        const hrQuery = await util.connection.getQuerySelectTop('records', 10, 'hr_clash')
        expect(hrQuery).toContain('hr_clash')
        expect(hrQuery).toContain('records')
      })
    })

    // Regression test for #2476 -> routine create script truncates large procedures
    it("Should be able to get routine create script", async () => {
      if (readonly) return;

      const routineName = 'sp_test_routine';
      const query = fs.readFileSync(path.resolve(__dirname, './scripts/large-stored-proc.sqlserver.sql'), 'utf-8');

      await util.knex.raw(query);

      const result = await util.connection.getRoutineCreateScript(routineName);
      const scriptStr = Array.isArray(result) ? result[0] : result;
      expect(scriptStr.length).toBeGreaterThan(4000);
    })
  })
}

TEST_VERSIONS.forEach(({ version, readonly }) => testWith(version, readonly));

runSshTests("sqlserver");
