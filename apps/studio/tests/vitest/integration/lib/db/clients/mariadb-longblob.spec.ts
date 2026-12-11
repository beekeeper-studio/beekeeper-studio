import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { GenericContainer, StartedTestContainer } from 'testcontainers'
import { DBTestUtil, dbtimeout } from '@tests/lib/db'

// A user keeps photos of pottery pieces in a LONGBLOB column, and running
// `SELECT * FROM piece` crashed Beekeeper Studio. DBeaver and HeidiSQL ran
// the same query fine.
//
// The query runs in the utility process, which sends the whole result,
// every byte of every image, to the window with port.postMessage
// (src-commercial/entrypoints/utility.ts). postMessage structured-clones the
// result first. Electron's V8 can't serialize a payload of a GB or so: the
// process dies with SIGTRAP, and there's no exception to catch. The app then
// shows "Utility Process Crashed". In the app that happens at ~2.2 GB of
// images (280 photos of 8 MB), the size this test uses.
//
// The grid only ever shows the first 256 characters of a binary cell, but the
// full value is fetched and sent anyway.
//
// This spec runs under Electron as Node (like the app's utility process), so
// structuredClone below hits the same limit as postMessage. While the bug is
// there it fails with "Worker exited unexpectedly", not an assertion error.
// That's why it's in its own file.

const PHOTOS = 280
const PHOTO_MB = 8

describe("MariaDB LONGBLOB images", () => {
  vi.setConfig({ testTimeout: dbtimeout, hookTimeout: dbtimeout })

  let container: StartedTestContainer
  let util: DBTestUtil

  beforeAll(async () => {
    container = await new GenericContainer("mariadb")
      .withEnvironment({
        "MYSQL_ROOT_PASSWORD": "test",
        "MYSQL_DATABASE": "test"
      })
      .withExposedPorts(3306)
      .withStartupTimeout(dbtimeout)
      .start()
    util = new DBTestUtil({
      client: 'mariadb',
      host: container.getHost(),
      port: container.getMappedPort(3306),
      user: 'root',
      password: 'test'
    }, "test", { dialect: 'mysql' })
    await util.setupdb()

    await util.knex.raw(`
      CREATE TABLE piece (
        id int unsigned NOT NULL AUTO_INCREMENT PRIMARY KEY,
        name varchar(100) NOT NULL,
        glaze varchar(100),
        image longblob
      )
    `)
    // The images are built on the server (a JPEG header plus filler), so
    // the test doesn't upload ~2 GB. Their contents don't matter, only size.
    for (let i = 1; i <= PHOTOS; i++) {
      await util.knex.raw(
        `INSERT INTO piece (name, glaze, image)
         VALUES (?, 'celadon', CONCAT(UNHEX('FFD8FFE000104A464946'), REPEAT(CHAR(?), ?)))`,
        [`Bowl ${i}`, i % 256, PHOTO_MB * 1024 * 1024 - 10]
      )
    }
  })

  afterAll(async () => {
    await util?.knex.raw('DROP TABLE IF EXISTS piece').catch(() => null)
    await util?.disconnect()
    await container?.stop()
  })

  it("SELECT * FROM piece returns a result the window can receive", async () => {
    const query = await util.connection.query("SELECT * FROM piece")
    const results = await query.execute()

    expect(results).toHaveLength(1)
    expect(results[0].rows).toHaveLength(PHOTOS)

    // What runHandler in utility.ts does with this result before the window
    // sees it: port.postMessage(reply) structured-clones it.
    const sent = structuredClone({ id: 'query/execute', type: 'reply', data: results })

    expect(sent.data[0].rows).toHaveLength(PHOTOS)
    expect(sent.data[0].fields.map((f) => f.name)).toEqual(['id', 'name', 'glaze', 'image'])
  })
})
