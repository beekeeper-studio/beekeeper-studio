import { describe, it, expect } from 'vitest'
import { PsqlConnector } from '@/lib/db/clients/postgresql/PsqlConnector'
import { MySqlConnector } from '@/lib/db/clients/mysql/MySqlConnector'
import { NoopConnector } from '@/lib/db/clients/DatabaseConnector'
import { findClient } from '@/lib/db/clients'
import ConnectionProvider from '@commercial/backend/lib/connection-provider'
import { SavedConnection } from '@/common/appdb/models/saved_connection'
import { IDbConnectionDatabase, IDbConnectionServerConfig } from '@/lib/db/types'
import { IDbConnectionServer } from '@/lib/db/backendTypes'

// With an SSH tunnel the socket is on the far side and connectTunnel forwards it
// to localHost:localPort, so the driver must dial the tunnel even in socket
// mode. Without a tunnel, socket mode means a socket on this machine.

const DATABASE: IDbConnectionDatabase = {
  database: 'postgres',
  connected: false,
  connecting: false,
  namespace: null,
}

const TUNNEL = { localHost: '127.0.0.1', localPort: 15432 }

function buildServer(
  config: Partial<IDbConnectionServerConfig> = {},
  sshTunnel: any = null
): IDbConnectionServer {
  return {
    db: {},
    sshTunnel,
    config: {
      client: 'postgresql',
      host: 'db.example.com',
      port: 5432,
      user: 'user',
      osUser: 'user',
      password: null,
      socketPath: '/var/run/postgresql',
      socketPathEnabled: false,
      ssl: false,
      ...config,
    },
  } as IDbConnectionServer
}

function pgConfig(
  config: Partial<IDbConnectionServerConfig> = {},
  sshTunnel: any = null
): Promise<any> {
  const server = buildServer(config, sshTunnel)
  const connector = new PsqlConnector({ server, database: DATABASE })
  // configDatabase is protected; the driver config it returns is what matters.
  return (connector as any).configDatabase(server, DATABASE)
}

function mysqlConfig(
  config: Partial<IDbConnectionServerConfig> = {},
  sshTunnel: any = null
): Promise<any> {
  const server = buildServer({ client: 'mysql', port: 3306, ...config }, sshTunnel)
  const connector = new MySqlConnector({ server, database: DATABASE })
  return (connector as any).configDatabase(server, DATABASE)
}

describe('postgres driver config - socket mode and SSH tunnel', () => {
  it('uses the socket path when socket mode is on and there is no tunnel', async () => {
    const config = await pgConfig({ socketPathEnabled: true })
    expect(config.host).toBe('/var/run/postgresql')
    expect(config.port).toBe(5432)
  })

  it('dials the forwarded socket through the tunnel when both are set', async () => {
    const config = await pgConfig(
      {
        socketPathEnabled: true,
        localHost: TUNNEL.localHost,
        localPort: TUNNEL.localPort,
      },
      TUNNEL
    )
    expect(config.host).toBe('127.0.0.1')
    expect(config.port).toBe(15432)
  })

  it('dials the tunnel when socket mode is off', async () => {
    const config = await pgConfig(
      { localHost: TUNNEL.localHost, localPort: TUNNEL.localPort },
      TUNNEL
    )
    expect(config.host).toBe('127.0.0.1')
    expect(config.port).toBe(15432)
  })

  it('takes the directory and port from a full socket file path', async () => {
    const config = await pgConfig({
      socketPathEnabled: true,
      socketPath: '/var/run/postgresql/.s.PGSQL.5433',
    })
    expect(config.host).toBe('/var/run/postgresql')
    expect(config.port).toBe(5433)
  })

  // PostgreSQL has no SSL on a Unix socket, so a ticked SSL box must not break
  // a socket connection, with or without a tunnel.
  it('ignores SSL in socket mode', async () => {
    const local = await pgConfig({ socketPathEnabled: true, ssl: true })
    expect(local.ssl).toBeUndefined()

    const tunnelled = await pgConfig(
      { socketPathEnabled: true, ssl: true, localHost: TUNNEL.localHost, localPort: TUNNEL.localPort },
      TUNNEL
    )
    expect(tunnelled.ssl).toBeUndefined()
  })

  it('keeps SSL for a TCP connection through a tunnel', async () => {
    const config = await pgConfig(
      { ssl: true, localHost: TUNNEL.localHost, localPort: TUNNEL.localPort },
      TUNNEL
    )
    expect(config.ssl).toBeDefined()
  })

  it('gives the tunnel the socket file, not the directory', () => {
    const server = buildServer({ socketPathEnabled: true, port: 5433 })
    const connector = new PsqlConnector({ server, database: DATABASE })
    expect((connector as any).tunnelSocketPath()).toBe('/var/run/postgresql/.s.PGSQL.5433')
  })

  it('gives the tunnel no socket when socket mode is off', () => {
    const connector = new PsqlConnector({ server: buildServer(), database: DATABASE })
    expect((connector as any).tunnelSocketPath()).toBeUndefined()
  })

  it('keeps the host and port with neither a tunnel nor socket mode', async () => {
    const config = await pgConfig({ host: 'db.example.com', port: 6543 })
    expect(config.host).toBe('db.example.com')
    expect(config.port).toBe(6543)
  })
})

describe('mysql driver config - socket mode and SSH tunnel', () => {
  it('uses the socket path when socket mode is on and there is no tunnel', async () => {
    const config = await mysqlConfig({ socketPathEnabled: true })
    expect(config.socketPath).toBe('/var/run/postgresql')
    expect(config.host).toBeNull()
    expect(config.port).toBeNull()
  })

  it('dials the forwarded socket through the tunnel when both are set', async () => {
    const config = await mysqlConfig(
      {
        socketPathEnabled: true,
        localHost: TUNNEL.localHost,
        localPort: TUNNEL.localPort,
      },
      TUNNEL
    )
    expect(config.socketPath).toBeUndefined()
    expect(config.host).toBe('127.0.0.1')
    expect(config.port).toBe(15432)
  })

  it('ignores SSL in socket mode', async () => {
    const config = await mysqlConfig(
      { socketPathEnabled: true, ssl: true, localHost: TUNNEL.localHost, localPort: TUNNEL.localPort },
      TUNNEL
    )
    expect(config.ssl).toBeUndefined()
  })

  // The server sees a socket, so the driver must log in the way a socket
  // client does, even though it dials the tunnel over TCP.
  it('logs in as a socket client through the tunnel', async () => {
    const tunnelled = await mysqlConfig(
      { socketPathEnabled: true, localHost: TUNNEL.localHost, localPort: TUNNEL.localPort },
      TUNNEL
    )
    expect(tunnelled.authPlugins.caching_sha2_password).toBeDefined()

    const tcp = await mysqlConfig(
      { localHost: TUNNEL.localHost, localPort: TUNNEL.localPort },
      TUNNEL
    )
    expect(tcp.authPlugins.caching_sha2_password).toBeUndefined()
  })

  it('gives the tunnel the socket path as it is', () => {
    const server = buildServer({
      client: 'mysql',
      socketPathEnabled: true,
      socketPath: '/var/run/mysqld/mysqld.sock',
    })
    const connector = new MySqlConnector({ server, database: DATABASE })
    expect((connector as any).tunnelSocketPath()).toBe('/var/run/mysqld/mysqld.sock')
  })
})

describe('connectors without socket support', () => {
  // A stale socketPathEnabled flag on a database with no socket mode keeps the
  // TCP forward it always had.
  // Bedrock uses the MySQL connector, which can forward a socket, so it has
  // to be turned away before it gets there (createServer does this).
  it('include Bedrock', () => {
    expect(findClient('bedrock').supportsSocketPath).toBe(false)
    expect(findClient('mysql').supportsSocketPath).toBe(true)
  })

  // StarRocks only listens on TCP.
  it('include StarRocks', () => {
    expect(findClient('starrocks').supportsSocketPath).toBe(false)
  })

  // A saved connection can keep the flag from before, with no way to turn it
  // off in the form. It connects by host and port.
  it('ignore a socket flag left on a saved connection', () => {
    const convert = (connectionType: string) =>
      ConnectionProvider.convertConfig(
        { connectionType, host: 'db.example.com', port: 9030, socketPathEnabled: true } as any,
        'user',
        {} as any
      )
    expect(convert('starrocks').socketPathEnabled).toBe(false)
    expect(convert('bedrock').socketPathEnabled).toBe(false)
    expect(convert('mysql').socketPathEnabled).toBe(true)
  })
})

describe('default socket paths', () => {
  const defaultFor = (connectionType: string) => {
    const connection = new SavedConnection()
    connection.connectionType = connectionType as any
    return connection.socketPath
  }

  it('match where each database puts its socket', () => {
    expect(defaultFor('postgresql')).toBe('/var/run/postgresql')
    expect(defaultFor('greengage')).toBe('/tmp')
    expect(defaultFor('mysql')).toBe('/var/run/mysqld/mysqld.sock')
    expect(defaultFor('tidb')).toBe('/tmp/tidb-4000.sock')
  })

  it('give the tunnel no socket', () => {
    const server = buildServer({ client: 'mongodb', socketPathEnabled: true })
    const connector = new NoopConnector({ server, database: DATABASE })
    expect((connector as any).tunnelSocketPath()).toBeUndefined()
  })
})
