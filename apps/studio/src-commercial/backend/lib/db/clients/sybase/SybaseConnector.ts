import { readFileSync } from 'fs';
import { createPool, isAseError, type Pool, type PoolOptions, type PooledConnection } from 'sybase-ase-node';
import BksConfig from '@/common/bksConfig';
import { DatabaseConnector, type ConnectOptions } from '@/lib/db/clients/DatabaseConnector';
import rawLog from '@bksLogger';

const log = rawLog.scope('sybase-connector');

// Errors after which the connection is gone, not just the request.
const CONNECTION_LOST_CODES = ['ECLOSED', 'ESOCKET', 'ECANCEL_TIMEOUT', 'EPROTOCOL'];

export class SybaseConnector extends DatabaseConnector<PooledConnection> {
  pool: Pool | null = null;

  protected async doConnect(options: ConnectOptions): Promise<void> {
    const config = this.server.config;
    const tunneled = !!this.server.sshTunnel;

    const poolOptions: PoolOptions = {
      host: tunneled ? config.localHost : config.host,
      port: Number(tunneled ? config.localPort : config.port) || 5000,
      user: config.user,
      password: config.password ?? '',
      database: this.database.database || undefined,
      appName: 'Beekeeper Studio',
      max: BksConfig.db.sybase?.maxConnections ?? BksConfig.db.default.maxConnections,
      // Values the app shows and edits as text: exact, and safe to send over IPC
      types: { bigint: 'string' },
      tls: config.ssl ? this.tlsOptions() : undefined,
    };

    this.pool = createPool(poolOptions);

    // Open one connection now, so a wrong host or password fails the connect
    try {
      const conn = await this.pool.acquire({ signal: options.signal });
      await conn.release();
    } catch (err) {
      await this.pool.end().catch(() => undefined);
      this.pool = null;
      throw err;
    }
  }

  protected async doDisconnect(): Promise<void> {
    const pool = this.pool;
    this.pool = null;
    await pool?.end();
  }

  protected async doGetClient(): Promise<PooledConnection> {
    return await this.pool.acquire();
  }

  protected isConnectionLostError(err: any): boolean {
    return isAseError(err) && CONNECTION_LOST_CODES.includes(err.code);
  }

  /** Runs `fn` with a connection of its own, given back to the pool after. */
  async withConnection<T>(fn: (conn: PooledConnection) => Promise<T>): Promise<T> {
    const conn = await this.getRawConnection();
    try {
      return await fn(conn);
    } catch (err) {
      throw this.handleError(err);
    } finally {
      await conn.release().catch((e) => log.warn('release failed', e));
    }
  }

  private tlsOptions() {
    const config = this.server.config;
    return {
      ca: config.sslCaFile ? readFileSync(config.sslCaFile) : undefined,
      cert: config.sslCertFile ? readFileSync(config.sslCertFile) : undefined,
      key: config.sslKeyFile ? readFileSync(config.sslKeyFile) : undefined,
      rejectUnauthorized: config.sslRejectUnauthorized ?? true,
      // ASE 15.7 and 16.0 before SP03 speak only TLS 1.0
      minVersion: 'TLSv1' as const,
      ciphers: 'DEFAULT@SECLEVEL=0',
    };
  }
}
