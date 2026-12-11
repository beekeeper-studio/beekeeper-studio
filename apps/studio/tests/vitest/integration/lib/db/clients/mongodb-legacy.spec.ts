import { describe, it, expect, vi, beforeAll, afterAll } from "vitest"
import { dbtimeout } from "@tests/lib/db"
import { GenericContainer, StartedTestContainer, Wait } from "testcontainers";
import { MongoClient as LegacyMongoClient } from "mongodb-legacy";
import { BasicDatabaseClient } from "@/lib/db/clients/BasicDatabaseClient";
import { createServer } from "@commercial/backend/lib/db/server";
import { DatabaseElement } from "@/lib/db/types";
import { setupDB } from "./mongodb/setupDb";

// MongoDB 4.0 (wire version 7) is only supported by the legacy driver,
// enabled with the `mongoLegacyServer` connection option.
describe(`MongoDB 4.0 (legacy server)`, () => {
  vi.setConfig({ testTimeout: dbtimeout, hookTimeout: dbtimeout });

  let container: StartedTestContainer;
  let connection: BasicDatabaseClient<any>;
  let url: string;

  beforeAll(async () => {
    container = await new GenericContainer('mongo:4.0')
      .withName("testmongodb40")
      .withEnvironment({
        "MONGO_INITDB_ROOT_USERNAME": "beekeeper",
        "MONGO_INITDB_ROOT_PASSWORD": "test",
        "MONGO_INITDB_DATABASE": "bee"
      })
      .withExposedPorts(27017)
      .withStartupTimeout(dbtimeout)
      .withHealthCheck({
        // mongo:4.0 ships the legacy `mongo` shell, not mongosh
        test: ["CMD", "mongo", "--quiet", "--eval", "db.adminCommand('ping')"],
        interval: 2000,
        timeout: 3000,
        retries: 10,
        startPeriod: 5000
      })
      .withWaitStrategy(Wait.forHealthCheck())
      .start();

    const host = container.getHost();
    const port = container.getMappedPort(27017);
    url = `mongodb://beekeeper:test@${host}:${port}/bee?authSource=admin`;

    await setupDB(url, LegacyMongoClient);

    const server = createServer({
      client: 'mongodb',
      url,
      options: { mongoLegacyServer: true },
    } as any);
    connection = server.createConnection("bee");
    await connection.connect();
  })

  afterAll(async () => {
    if (connection) {
      await connection.disconnect();
    }
    if (container) {
      await container.stop();
    }
  })

  it("should not connect without the legacy option", async () => {
    const server = createServer({ client: 'mongodb', url } as any);
    const modern = server.createConnection("bee");

    await expect(modern.connect()).rejects.toThrow(/wire version/i);
  });

  it("should report the server version", async () => {
    expect(await connection.versionString()).toMatch(/^4\.0\./);
  });

  it("should list collections and columns", async () => {
    const tables = await connection.listTables();
    const names = tables.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(['users', 'jobs', 'addresses']));

    const columns = await connection.listTableColumns("users");
    expect(columns.map((c) => c.columnName)).toEqual(expect.arrayContaining(['name', 'age', 'email']));
  });

  it("should read, filter and sort documents", async () => {
    const r = await connection.selectTop(
      'users', 0, 10,
      [{ field: 'age', dir: 'DESC' }],
      [{ field: 'name', type: 'in', value: ['Charlie', 'David', 'Eve'] }]
    );
    expect(r.result.map((u: any) => u.name)).toEqual(['Eve', 'David', 'Charlie']);
  });

  it("should insert, update and delete documents", async () => {
    const collection = `legacy_crud_${Date.now()}`;
    try {
      await connection.createTable({ table: collection });
      await connection.executeApplyChanges({
        updates: [], deletes: [],
        inserts: [{ table: collection, data: [{ name: 'a', status: 'pending' }] }]
      });

      const [doc] = (await connection.selectTop(collection, 0, 1, [], [])).result;
      const primaryKeys = [{ column: '_id', value: doc._id }];

      await connection.executeApplyChanges({
        inserts: [], deletes: [],
        updates: [{ table: collection, column: 'status', value: 'done', primaryKeys }]
      });
      expect((await connection.selectTop(collection, 0, 1, [], [])).result[0].status).toBe('done');

      await connection.executeApplyChanges({
        inserts: [], updates: [],
        deletes: [{ table: collection, primaryKeys }]
      });
      expect((await connection.selectTop(collection, 0, 1, [], [])).result).toHaveLength(0);
    } finally {
      await connection.dropElement(collection, DatabaseElement.TABLE).catch(() => undefined);
    }
  });

  it("should run shell commands", async () => {
    const [result] = await connection.executeCommand("db.users.find({ age: { $gt: 30 } })");
    expect(result.rowCount).toBe(3);
  });

  it("should run SQL queries", async () => {
    const [result] = await connection.executeQuery("SELECT name FROM users WHERE age < 35");
    expect(result.rows.map((r: any) => r.name).sort()).toEqual(['Alice', 'Bob']);
  });
});
