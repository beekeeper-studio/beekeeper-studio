import { describe, it, expect, vi, beforeAll, afterAll } from "vitest"
import { GenericContainer, StartedTestContainer, Wait } from "testcontainers"
import knexlib from 'knex'
import { IDbConnectionServerConfig } from "@/lib/db/types"
import { DBTestUtil, Options } from "@tests/lib/db"
import Client_Db2 from '@shared/lib/knex-db2'
import { runCommonTests } from "./all"

// Db2 needs a few minutes to create its instance and database on first start.
const timeout = 15 * 60 * 1000

// Point DB2_TEST_HOST (and DB2_TEST_PORT, DB2_TEST_DATABASE, DB2_TEST_USER,
// DB2_TEST_PASSWORD) at a running Db2 to skip the container.
// DB2_TEST_IMAGE picks another image, e.g. ibmcom/db2:11.5.8.0 on Docker Hub.
const image = process.env.DB2_TEST_IMAGE || 'icr.io/db2_community/db2:11.5.9.0'

describe("Db2 Tests", () => {
  vi.setConfig({ testTimeout: timeout, hookTimeout: timeout })

  let container: StartedTestContainer
  let util: DBTestUtil

  beforeAll(async () => {
    let host = process.env.DB2_TEST_HOST
    let port = Number(process.env.DB2_TEST_PORT || 50000)
    if (!host) {
      container = await new GenericContainer(image)
        .withPrivilegedMode()
        .withEnvironment({
          LICENSE: 'accept',
          DB2INSTANCE: 'db2inst1',
          DB2INST1_PASSWORD: 'password',
          DBNAME: 'testdb',
          ARCHIVE_LOGS: 'false',
          AUTOCONFIG: 'false',
          SAMPLEDB: 'false',
          TEXT_SEARCH: 'false',
          PERSISTENT_HOME: 'false',
        })
        .withExposedPorts(50000)
        .withWaitStrategy(Wait.forLogMessage(/Setup has completed/))
        .withStartupTimeout(timeout)
        .start()
      host = container.getHost()
      port = container.getMappedPort(50000)
    }

    const user = process.env.DB2_TEST_USER || 'db2inst1'
    const password = process.env.DB2_TEST_PASSWORD || 'password'
    const database = process.env.DB2_TEST_DATABASE || 'testdb'
    const config = {
      client: 'db2',
      host,
      port,
      user,
      password,
      osUser: null,
      ssh: null,
      sslCaFile: null,
      sslCertFile: null,
      sslKeyFile: null,
      sslRejectUnauthorized: false,
      ssl: false,
      domain: null,
      socketPath: null,
      socketPathEnabled: false,
      readOnlyMode: false,
    } as IDbConnectionServerConfig
    const options: Options = {
      dialect: 'db2',
      defaultSchema: user.toUpperCase(),
      // Db2 has no CREATE DATABASE statement (it is a CLP command).
      skipCreateDatabase: true,
      // Primary key columns must be NOT NULL in Db2.
      queryTestsTableCreationQuery: 'create table one_record(one integer not null primary key)',
      knex: knexlib({
        client: Client_Db2 as any,
        connection: { host, port, database, user, password },
        pool: { min: 0, max: 5 },
      }),
    }
    util = new DBTestUtil(config, database, options)
    await util.setupdb()
  })

  afterAll(async () => {
    await util?.disconnect()
    await container?.stop()
  })

  describe("Common Tests", () => {
    runCommonTests(() => util)
  })

  describe("Param tests", () => {
    it("Should be able to handle positional (?) params", async () => {
      await util.paramTest(['?'])
    })

    it("Should be able to handle named (:name) params", async () => {
      await util.paramTest([':id', ':data', ':is_draft'])
    })
  })

  describe("Db2 specifics", () => {
    it("reports the server version", async () => {
      expect(await util.connection.versionString()).toMatch(/^Db2 LUW 11\.5/)
    })

    it("runs several statements and returns each result", async () => {
      const results = await util.connection.executeQuery(
        "values (1, 'a'); select count(*) as n from sysibm.sysdummy1;"
      )
      expect(results).toHaveLength(2)
      expect(results[0].fields.map((f) => f.name)).toEqual(['1', '2'])
      expect(Object.values(results[1].rows[0])).toEqual([1])
    })

    it("returns every result set of a procedure", async () => {
      await util.connection.executeQuery(`
        CREATE OR REPLACE PROCEDURE two_sets ()
        LANGUAGE SQL
        DYNAMIC RESULT SETS 2
        BEGIN
          DECLARE c1 CURSOR WITH RETURN FOR VALUES 1;
          DECLARE c2 CURSOR WITH RETURN FOR VALUES ('x', 'y');
          OPEN c1;
          OPEN c2;
        END
      `)
      const results = await util.connection.executeQuery('CALL two_sets()')
      expect(results).toHaveLength(2)
      expect(results[1].fields).toHaveLength(2)
    })

    it("cancels a running query", async () => {
      const query = await util.connection.query(
        'SELECT COUNT_BIG(*) FROM SYSCAT.COLUMNS a, SYSCAT.COLUMNS b, SYSCAT.COLUMNS c'
      )
      const running = query.execute()
      await new Promise((resolve) => setTimeout(resolve, 500))
      await query.cancel()
      await expect(running).rejects.toThrow()
      // The connections are still usable afterwards.
      const [result] = await util.connection.executeQuery('VALUES 1')
      expect(result.rows).toHaveLength(1)
    })

    it("runs an anonymous BEGIN ... END block as one statement", async () => {
      const results = await util.connection.executeQuery(`
        BEGIN
          DECLARE n INTEGER DEFAULT 1;
          SET n = n + 1;
        END;
      `)
      expect(results).toHaveLength(1)
    })

    it("rolls back to a savepoint without ending the transaction", async () => {
      const conn = util.connection
      const tabId = 9001
      await conn.executeQuery('create table "savepoint_test" ("id" integer not null)')
      await conn.reserveConnection(tabId)
      try {
        await conn.startTransaction(tabId)
        await conn.executeQuery(
          'insert into "savepoint_test" values (1); savepoint sp1 on rollback retain cursors; ' +
          'insert into "savepoint_test" values (2); rollback to savepoint sp1;',
          { tabId }
        )
        await conn.commitTransaction(tabId)
      } finally {
        await conn.releaseConnection(tabId)
      }
      const [result] = await conn.executeQuery('select "id" from "savepoint_test"')
      expect(Object.values(result.rows[0])).toEqual([1])
      expect(result.rows).toHaveLength(1)
    })

    it("streams a query that ends with a semicolon", async () => {
      const { cursor } = await util.connection.queryStream('values (1), (2);', 10)
      await cursor.start()
      const rows = await cursor.read()
      await cursor.close()
      expect(rows).toHaveLength(2)
    })

    it("lists the database in read-only mode", async () => {
      const readOnly = util.connection as any
      const previous = readOnly.readOnlyMode
      readOnly.readOnlyMode = true
      try {
        expect(await util.connection.listDatabases()).toEqual(['TESTDB'])
      } finally {
        readOnly.readOnlyMode = previous
      }
    })
  })
})
