import { describe, it, expect, vi, beforeAll, afterAll } from "vitest"
import { DockerComposeEnvironment, Wait } from 'testcontainers'
import ConnectionProvider from '@commercial/backend/lib/connection-provider';
import { dbtimeout } from '@tests/lib/db'
import { TestOrmConnection } from '@tests/lib/TestOrmConnection';

// Socket mode through an SSH tunnel, for the MySQL family. The databases in
// ssh-socket.yml have no network: each shares its socket directory with the
// ssh container, and the tunnel forwards that socket. PostgreSQL's socket
// tunnel is tested in ssh.spec.js, next to the other PostgreSQL tunnels.

const DATABASES = [
  {
    connectionType: 'mysql',
    socketPath: '/sockets/mysql/mysqld.sock',
    username: 'root',
    password: 'example',
    database: 'integration_test',
  },
  {
    connectionType: 'mariadb',
    socketPath: '/sockets/mariadb/mysqld.sock',
    username: 'root',
    password: 'example',
    database: 'integration_test',
  },
  {
    connectionType: 'tidb',
    socketPath: '/sockets/tidb/tidb-4000.sock',
    username: 'root',
    password: '',
    database: 'test',
  },
]

describe("SSH Tunnel Tests (Unix sockets)", () => {
  vi.setConfig({ testTimeout: dbtimeout, hookTimeout: dbtimeout })

  let environment
  let sshContainer

  beforeAll(async () => {
    await TestOrmConnection.connect()

    environment = await new DockerComposeEnvironment("tests/docker", "ssh-socket.yml")
      // "port: 3306" is the real server. The one that runs the init scripts
      // first logs "port: 0".
      .withWaitStrategy('test_ssh_socket_mysql', Wait.forLogMessage(/mysqld: ready for connections.*port: 3306/))
      .withWaitStrategy('test_ssh_socket_mariadb', Wait.forLogMessage(/port: 3306/))
      .withWaitStrategy('test_ssh_socket_tidb', Wait.forLogMessage(/server is running MySQL protocol.*socket/))
      .withWaitStrategy('test_ssh_socket', Wait.forListeningPorts())
      .withStartupTimeout(dbtimeout)
      .up()

    sshContainer = environment.getContainer('test_ssh_socket')
  })

  afterAll(async () => {
    if (environment) {
      await environment.stop()
    }
    await TestOrmConnection.disconnect()
  })

  function socketConfig(db, overrides = {}) {
    return {
      connectionType: db.connectionType,
      // not reachable from here, so a query can only work through the socket
      host: 'not-a-real-host',
      port: 3306,
      username: db.username,
      password: db.password,
      socketPathEnabled: true,
      socketPath: db.socketPath,
      sshEnabled: true,
      sshMode: 'userpass',
      sshHost: sshContainer.getHost(),
      sshPort: sshContainer.getMappedPort(2222),
      sshUsername: 'beekeeper',
      sshPassword: 'password',
      ...overrides,
    }
  }

  async function selectOne(config, database) {
    const db = ConnectionProvider.for(config).createConnection(database)
    try {
      await db.connect()
      const query = await db.query('select 1 as one')
      const results = await query.execute()
      return results[0].rows[0]
    } finally {
      await db.disconnect().catch(() => { /* never connected */ })
    }
  }

  describe.each(DATABASES)("$connectionType", (db) => {
    it("should connect to the socket and run a query", async () => {
      expect(await selectOne(socketConfig(db), db.database)).toBeTruthy()
    })

    // The SSL settings are for TCP connections. Socket mode ignores them.
    it("should work with SSL turned on", async () => {
      expect(await selectOne(socketConfig(db, { ssl: true }), db.database)).toBeTruthy()
    })

    it("should say which socket could not be opened", async () => {
      await expect(selectOne(socketConfig(db, { socketPath: '/sockets/nope.sock' }), db.database))
        .rejects.toThrow(/Could not open socket \/sockets\/nope\.sock on the SSH server/)
    })
  })
})
