import { describe, it, expect, vi, beforeAll, afterAll } from "vitest"
import { DockerComposeEnvironment, Wait } from 'testcontainers'
import { DBTestUtil } from '@tests/lib/db'
import { runCommonTests } from '../all'
import ConnectionProvider from '@commercial/backend/lib/connection-provider'
import { TestOrmConnection } from '@tests/lib/TestOrmConnection'

const greengageTimeout = 600_000

export type GreengageVersion = '6' | '7'

// `sshService` is an ssh container that shares the cluster's socket directory
// (mounted at /sockets/greengage), for the socket-over-SSH test. One version is
// enough: the tunnel code is the same for both.
const VERSION_CONFIG: Record<GreengageVersion, { composeFile: string; serviceName: string; port: number; sshService?: string }> = {
  '6': { composeFile: 'greengage6.yml', serviceName: 'test_greengage6', port: 6000, sshService: 'test_greengage6_ssh' },
  '7': { composeFile: 'greengage7.yml', serviceName: 'test_greengage7', port: 7000 },
}

const pgHbaCmd = [
  'bash', '-c',
  "TRUST=$'host all all 0.0.0.0/0 trust\\nlocal all all trust'; " +
  "for hba in $(find / -path '*/gpdemo/datadirs/*' -name pg_hba.conf 2>/dev/null); do " +
  '[ -f "$hba" ] && { echo "$TRUST"; cat "$hba"; } > "${hba}.new" && mv "${hba}.new" "$hba" && chown gpadmin:gpadmin "$hba"; ' +
  "done; " +
  "su - gpadmin -c 'source /usr/local/greengage-db-devel/greengage_path.sh 2>/dev/null; cd /gpdb_src/gpAux/gpdemo 2>/dev/null && source gpdemo-env.sh 2>/dev/null && gpstop -u'",
]

// Each version has its own spec file (greengage6.spec.ts, greengage7.spec.ts)
// so CI runs them as separate, parallel jobs: every version has to pull a ~1GB
// image and initialise a cluster before its first test.
export function runGreengageTests(version: GreengageVersion) {
  const { composeFile, serviceName, port, sshService } = VERSION_CONFIG[version]

  describe(`Greengage client v${version} (PostgreSQL-compatible)`, () => {
    vi.setConfig({ testTimeout: greengageTimeout, hookTimeout: greengageTimeout })

    let environment: Awaited<ReturnType<DockerComposeEnvironment['up']>>
    let util: DBTestUtil

    beforeAll(async () => {
      environment = await new DockerComposeEnvironment('tests/docker', composeFile)
        .withWaitStrategy(
          serviceName,
          Wait.forLogMessage(/Signalling all postmaster processes to reload/, 1)
        )
        .withStartupTimeout(greengageTimeout)
        .up()

      const container = environment.getContainer(serviceName)
      // Apply pg_hba.conf trust rule for external connections (Docker host IP)
      await container.exec(pgHbaCmd)

      const host = container.getHost()
      const mappedPort = container.getMappedPort(port)

      const config = {
        client: 'greengage' as const,
        host,
        port: mappedPort,
        user: 'gpadmin',
        password: '',
        osUser: 'foo',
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
      }

      util = new DBTestUtil(config, 'postgres', {
        dialect: 'greengage',
        defaultSchema: 'public',
        knexConnectionOptions: { host, port: mappedPort },
        // Greengage v6 (Greenplum 6 / PostgreSQL 9.4) does not support GENERATED columns (added in PG 12)
        ...(version === '6' && { skipGeneratedColumns: true }),
      })
      await util.setupdb()
    })

    afterAll(async () => {
      await util.disconnect()
      if (environment) {
        await environment.stop()
      }
    })

    describe('Common tests (postgres syntax)', () => {
      runCommonTests(() => util)
    })

    // Socket mode through an SSH tunnel. The coordinator's port is not passed
    // as a host, so the query can only work through the socket.
    describe.runIf(sshService)('Unix socket over SSH', () => {
      beforeAll(async () => {
        await TestOrmConnection.connect()
      })

      afterAll(async () => {
        await TestOrmConnection.disconnect()
      })

      async function selectOne(socketPath: string) {
        const ssh = environment.getContainer(sshService)
        const db = ConnectionProvider.for({
          connectionType: 'greengage',
          host: 'not-a-real-host',
          port,
          username: 'gpadmin',
          password: '',
          socketPathEnabled: true,
          socketPath,
          sshEnabled: true,
          sshMode: 'userpass',
          sshHost: ssh.getHost(),
          sshPort: ssh.getMappedPort(2222),
          sshUsername: 'beekeeper',
          sshPassword: 'password',
        } as any).createConnection('postgres')
        try {
          await db.connect()
          const query = await db.query('select 1 as one')
          const results = await query.execute()
          return results[0].rows[0]
        } finally {
          await db.disconnect().catch(() => { /* never connected */ })
        }
      }

      it('should connect with the socket directory', async () => {
        expect(await selectOne('/sockets/greengage')).toBeTruthy()
      })

      it('should connect with the full path of the socket file', async () => {
        expect(await selectOne(`/sockets/greengage/.s.PGSQL.${port}`)).toBeTruthy()
      })
    })
  })
}
