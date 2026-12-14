import fs from 'fs';
import iconv from 'iconv-lite';
import * as hdb from 'hdb';
import rawLog from '@bksLogger';
import { HanaAuthType, IDbConnectionServerConfig } from '@/lib/db/types';

const log = rawLog.scope('hana/pool');

// SAP HANA SQL Command Network Protocol TypeCode values (matching hdb/lib/protocol/common/TypeCode)
export const HanaTypeCode = {
  NULL: 0,
  TINYINT: 1,
  SMALLINT: 2,
  INT: 3,
  BIGINT: 4,
  DECIMAL: 5,
  REAL: 6,
  DOUBLE: 7,
  CHAR: 8,
  VARCHAR1: 9,
  NCHAR: 10,
  NVARCHAR: 11,
  BINARY: 12,
  VARBINARY: 13,
  DATE: 14,
  TIME: 15,
  TIMESTAMP: 16,
  CLOB: 25,
  NCLOB: 26,
  BLOB: 27,
  BOOLEAN: 28,
  STRING: 29,
  NSTRING: 30,
  LOCATOR: 31,
  NLOCATOR: 32,
  BSTRING: 33,
  VARCHAR2: 35,
  TEXT: 51,
  SHORTTEXT: 52,
  BINTEXT: 53,
  ALPHANUM: 55,
  LONGDATE: 61,
  SECONDDATE: 62,
  DAYDATE: 63,
  SECONDTIME: 64,
  BLOB_DISK: 71,
  CLOB_DISK: 72,
  NCLOB_DISK: 73,
  ST_GEOMETRY: 74,
  ST_POINT: 75,
  FIXED16: 76,
  FIXED8: 81,
  FIXED12: 82,
  REAL_VECTOR: 96,
} as const;

export const HANA_TYPE_NAMES: Record<number, string> = {
  [HanaTypeCode.NULL]: 'NULL',
  [HanaTypeCode.TINYINT]: 'TINYINT',
  [HanaTypeCode.SMALLINT]: 'SMALLINT',
  [HanaTypeCode.INT]: 'INTEGER',
  [HanaTypeCode.BIGINT]: 'BIGINT',
  [HanaTypeCode.DECIMAL]: 'DECIMAL',
  [HanaTypeCode.REAL]: 'REAL',
  [HanaTypeCode.DOUBLE]: 'DOUBLE',
  [HanaTypeCode.CHAR]: 'CHAR',
  [HanaTypeCode.VARCHAR1]: 'VARCHAR',
  [HanaTypeCode.NCHAR]: 'NCHAR',
  [HanaTypeCode.NVARCHAR]: 'NVARCHAR',
  [HanaTypeCode.BINARY]: 'BINARY',
  [HanaTypeCode.VARBINARY]: 'VARBINARY',
  [HanaTypeCode.DATE]: 'DATE',
  [HanaTypeCode.TIME]: 'TIME',
  [HanaTypeCode.TIMESTAMP]: 'TIMESTAMP',
  [HanaTypeCode.CLOB]: 'CLOB',
  [HanaTypeCode.NCLOB]: 'NCLOB',
  [HanaTypeCode.BLOB]: 'BLOB',
  [HanaTypeCode.BOOLEAN]: 'BOOLEAN',
  [HanaTypeCode.STRING]: 'VARCHAR',
  [HanaTypeCode.NSTRING]: 'NVARCHAR',
  [HanaTypeCode.LOCATOR]: 'BLOB',
  [HanaTypeCode.NLOCATOR]: 'NCLOB',
  [HanaTypeCode.BSTRING]: 'VARBINARY',
  [HanaTypeCode.VARCHAR2]: 'VARCHAR',
  [HanaTypeCode.TEXT]: 'TEXT',
  [HanaTypeCode.SHORTTEXT]: 'SHORTTEXT',
  [HanaTypeCode.BINTEXT]: 'BINTEXT',
  [HanaTypeCode.ALPHANUM]: 'ALPHANUM',
  [HanaTypeCode.LONGDATE]: 'TIMESTAMP',
  [HanaTypeCode.SECONDDATE]: 'SECONDDATE',
  [HanaTypeCode.DAYDATE]: 'DATE',
  [HanaTypeCode.SECONDTIME]: 'TIME',
  [HanaTypeCode.BLOB_DISK]: 'BLOB',
  [HanaTypeCode.CLOB_DISK]: 'CLOB',
  [HanaTypeCode.NCLOB_DISK]: 'NCLOB',
  [HanaTypeCode.ST_GEOMETRY]: 'ST_GEOMETRY',
  [HanaTypeCode.ST_POINT]: 'ST_POINT',
  [HanaTypeCode.FIXED16]: 'DECIMAL',
  [HanaTypeCode.FIXED8]: 'DECIMAL',
  [HanaTypeCode.FIXED12]: 'DECIMAL',
  [HanaTypeCode.REAL_VECTOR]: 'REAL_VECTOR',
};

export const TEXT_LOB_TYPE_CODES = new Set<number>([
  HanaTypeCode.CLOB,
  HanaTypeCode.NCLOB,
  HanaTypeCode.NLOCATOR,
  HanaTypeCode.TEXT,
  HanaTypeCode.CLOB_DISK,
  HanaTypeCode.NCLOB_DISK,
]);

export const BINARY_TYPE_CODES = new Set<number>([
  HanaTypeCode.BINARY,
  HanaTypeCode.VARBINARY,
  HanaTypeCode.BLOB,
  HanaTypeCode.LOCATOR,
  HanaTypeCode.BSTRING,
  HanaTypeCode.BINTEXT,
  HanaTypeCode.BLOB_DISK,
  HanaTypeCode.ST_GEOMETRY,
  HanaTypeCode.ST_POINT,
]);

// FunctionCodes that HANA executes cleanly but hdb@2.30.1 Result.prototype.handle rejects as unsupported
const UNSUPPORTED_OK_FUNCTION_CODES = new Set<number>([
  7,  // EXPLAIN
  11, // COMMIT
  12, // ROLLBACK
  13, // SAVEPOINT
]);

export const HANA_MAX_FETCH_SIZE = 32767;
export const DEFAULT_MAX_LOB_BYTES = 10 * 1024 * 1024; // 10 MiB interactive cap

export interface HanaColumnMeta {
  name: string;
  columnName?: string;
  tableName?: string;
  schemaName?: string;
  dataType: number;
  typeName: string;
  length?: number;
  fraction?: number;
}

export interface HanaRawExecutionResult {
  columns: HanaColumnMeta[];
  rows: any[][];
  affectedRows: number;
}

export interface HanaServerHandshakeInfo {
  connectionId?: string;
  fullVersionString?: string;
  cloudVersionString?: string;
  systemId?: string;
}

export interface PooledHanaConnection {
  client: any;
  inUse: boolean;
  lastUsedAt: number;
  destroyed: boolean;
  connectionId?: string;
  handshake: HanaServerHandshakeInfo;
}

export interface HanaPoolConfig {
  maxConnections: number;
  idleTimeout: number;
  connectionTimeout: number;
  fetchSize: number;
  packetSizeLimit: number;
}

export interface HanaClientOptionsResult {
  hdbOptions: Record<string, any>;
  useCesu8: boolean;
  fetchSize: number;
}

export function decodeTextLob(value: Buffer | string | null | undefined, useCesu8: boolean): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return value;
  if (Buffer.isBuffer(value)) {
    return useCesu8 ? iconv.decode(value, 'cesu8') : value.toString('utf8');
  }
  return String(value);
}

export function normalizeRowsAffected(value: unknown): number {
  if (typeof value === 'number') {
    return value >= 0 ? value : 0;
  }
  if (Array.isArray(value)) {
    return value.reduce((sum: number, item) => sum + (typeof item === 'number' && item >= 0 ? item : 0), 0);
  }
  return 0;
}

export function isLobObject(value: unknown): value is { createReadStream: () => NodeJS.ReadableStream; read: (cb: (err: any, buf: Buffer) => void) => void } {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Buffer.isBuffer(value) &&
    typeof (value as any).read === 'function' &&
    typeof (value as any).createReadStream === 'function'
  );
}

export async function readLobWithCap(lob: any, maxBytes = DEFAULT_MAX_LOB_BYTES): Promise<Buffer> {
  if (!Number.isFinite(maxBytes)) {
    return await new Promise<Buffer>((resolve, reject) => {
      lob.read((err: any, buffer: Buffer) => {
        if (err) return reject(err);
        resolve(buffer || Buffer.alloc(0));
      });
    });
  }

  return await new Promise<Buffer>((resolve, reject) => {
    const stream = lob.createReadStream();
    if (!stream) {
      return lob.read((err: any, buffer: Buffer) => {
        if (err) return reject(err);
        resolve(buffer ? buffer.subarray(0, maxBytes) : Buffer.alloc(0));
      });
    }
    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;

    const finish = (err?: any) => {
      if (settled) return;
      settled = true;
      stream.removeAllListeners();
      if (err) {
        reject(err);
      } else {
        resolve(Buffer.concat(chunks, total));
      }
    };

    stream.on('data', (chunk: Buffer) => {
      if (settled) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      const remaining = maxBytes - total;
      if (remaining <= 0) return;
      if (buf.length >= remaining) {
        chunks.push(buf.subarray(0, remaining));
        total += remaining;
        if (typeof lob.end === 'function') {
          lob.end();
        }
        finish();
      } else {
        chunks.push(buf);
        total += buf.length;
      }
    });
    stream.once('end', () => finish());
    stream.once('error', (err: any) => finish(err));
  });
}

export async function normalizeRowValues(
  row: any[],
  columns: HanaColumnMeta[],
  useCesu8: boolean,
  maxLobBytes = DEFAULT_MAX_LOB_BYTES
): Promise<any[]> {
  const out = new Array(row.length);
  for (let i = 0; i < row.length; i++) {
    let val = row[i];
    const col = columns[i];
    if (isLobObject(val)) {
      val = await readLobWithCap(val, maxLobBytes);
    }
    if (col && TEXT_LOB_TYPE_CODES.has(col.dataType) && Buffer.isBuffer(val)) {
      val = decodeTextLob(val, useCesu8);
    }
    out[i] = val;
  }
  return out;
}

export function mapResultSetMetadata(rawMeta: any[] = []): HanaColumnMeta[] {
  return rawMeta.map((col: any) => ({
    name: col.columnDisplayName || col.columnName || '',
    columnName: col.columnName,
    tableName: col.tableName,
    schemaName: col.schemaName,
    dataType: col.dataType,
    typeName: HANA_TYPE_NAMES[col.dataType] || `TYPE_${col.dataType}`,
    length: col.length,
    fraction: col.fraction,
  }));
}

export function buildHdbClientOptions(
  serverConfig: IDbConnectionServerConfig,
  databaseName: string | null | undefined,
  poolDefaults: Pick<HanaPoolConfig, 'connectionTimeout' | 'fetchSize' | 'packetSizeLimit'>,
  useSshTunnel = false
): HanaClientOptionsResult {
  const hanaOpts = serverConfig.hanaOptions || {};
  const host = useSshTunnel && serverConfig.localHost ? serverConfig.localHost : serverConfig.host;
  const port = useSshTunnel && serverConfig.localPort ? serverConfig.localPort : (serverConfig.port || 30015);
  const useCesu8 = !(hanaOpts.disableCesu8 === true);
  const configuredFetch = hanaOpts.fetchSize || poolDefaults.fetchSize || 10000;
  const fetchSize = Math.max(1, Math.min(configuredFetch, HANA_MAX_FETCH_SIZE));

  const opts: Record<string, any> = {
    host,
    port: Number(port),
    initializationTimeout: poolDefaults.connectionTimeout || 30000,
    fetchSize,
    packetSizeLimit: poolDefaults.packetSizeLimit || 1048576,
    dataFormatSupport: 9,
    vectorOutputType: 'Array',
    ignoreDefaultLobType: true,
    useCesu8,
    compress: hanaOpts.compress !== false,
    'SESSIONVARIABLE:APPLICATION': 'Beekeeper Studio',
  };

  // Only pass databaseName when explicitly provided (on-premise MDC routing).
  // Passing databaseName to SAP HANA Cloud triggers MDC lookup and can fail connections.
  const trimmedDb = databaseName?.trim();
  if (trimmedDb) {
    opts.databaseName = trimmedDb;
  }

  // Authentication
  const authType = hanaOpts.authType || HanaAuthType.Password;
  if (authType === HanaAuthType.JWT) {
    opts.token = hanaOpts.token || serverConfig.password || '';
  } else if (authType === HanaAuthType.SAML) {
    opts.assertion = hanaOpts.assertion || serverConfig.password || '';
  } else if (authType === HanaAuthType.X509) {
    opts.authenticationX509 = hanaOpts.x509Cert || serverConfig.sslCertFile || '';
    if (hanaOpts.x509KeyPassword) {
      opts.authenticationX509Password = hanaOpts.x509KeyPassword;
    }
  } else {
    opts.user = serverConfig.user || '';
    opts.password = serverConfig.password || '';
  }

  // TLS: hdb's util.shouldUseTLS checks `'ca' in options || 'cert' in options || 'key' in options || port === 443`,
  // so NEVER attach undefined TLS keys when SSL is off.
  // Matches Beekeeper Studio's CommonSsl behavior: without certificate files on non-443 ports,
  // trust self-signed on-premise HANA certificates by default; verify when cert files or port 443 are used.
  const isCloudPort = Number(port) === 443;
  const hasCertFiles = Boolean(serverConfig.sslCaFile || serverConfig.sslCertFile || serverConfig.sslKeyFile);
  const tlsActive = Boolean(serverConfig.ssl) || isCloudPort;
  if (tlsActive) {
    opts.useTLS = true;
    opts.rejectUnauthorized = hasCertFiles || isCloudPort
      ? serverConfig.sslRejectUnauthorized !== false
      : false;
    if (serverConfig.sslCaFile) {
      opts.ca = fs.readFileSync(serverConfig.sslCaFile);
      opts.sslUseDefaultTrustStore = true;
    }
    if (serverConfig.sslCertFile) {
      opts.cert = fs.readFileSync(serverConfig.sslCertFile);
    }
    if (serverConfig.sslKeyFile) {
      opts.key = fs.readFileSync(serverConfig.sslKeyFile);
    }
  }

  return { hdbOptions: opts, useCesu8, fetchSize };
}

export function patchHdbClient(client: any): any {
  const origCreateResult = client._createResult.bind(client);
  client._createResult = function patchedCreateResult(connection: any, resultOptions: any) {
    const result = origCreateResult(connection, resultOptions);
    const origHandle = result.handle.bind(result);
    result.handle = function patchedHandle(err: any, reply: any, cb: any) {
      if (!err && reply && UNSUPPORTED_OK_FUNCTION_CODES.has(reply.functionCode)) {
        cb(null, normalizeRowsAffected(reply.rowsAffected));
        return;
      }
      return origHandle(err, reply, cb);
    };
    return result;
  };
  return client;
}

export async function fetchResultSet(
  rs: any,
  useCesu8: boolean,
  maxLobBytes = DEFAULT_MAX_LOB_BYTES
): Promise<HanaRawExecutionResult> {
  const columns = mapResultSetMetadata(rs.metadata || []);
  const rows: any[][] = [];

  try {
    await new Promise<void>((resolve, reject) => {
      const stream = rs.createArrayStream();
      let failed = false;
      let chain = Promise.resolve();

      const fail = (err: any) => {
        if (failed) return;
        failed = true;
        stream.pause();
        reject(err);
      };

      stream.on('data', (batch: any[][]) => {
        if (failed) return;
        stream.pause();
        chain = chain
          .then(async () => {
            for (const row of batch) {
              rows.push(await normalizeRowValues(row, columns, useCesu8, maxLobBytes));
            }
            if (!failed) {
              stream.resume();
            }
          })
          .catch(fail);
      });

      stream.once('error', fail);
      stream.once('end', () => {
        chain.then(() => {
          if (!failed) resolve();
        }, fail);
      });
    });
  } finally {
    if (!rs.closed) {
      await new Promise<void>((resolve) => {
        try {
          rs.close(() => resolve());
        } catch {
          resolve();
        }
      });
    }
  }

  return { columns, rows, affectedRows: 0 };
}

export class HanaPool {
  private readonly serverConfig: IDbConnectionServerConfig;
  private readonly databaseName: string | null | undefined;
  private readonly useSshTunnel: boolean;
  private readonly poolConfig: HanaPoolConfig;
  private readonly connections: Set<PooledHanaConnection> = new Set();
  private readonly waiters: Array<{ resolve: (c: PooledHanaConnection) => void; reject: (e: any) => void; timer: ReturnType<typeof setTimeout> }> = [];
  private evictionTimer: ReturnType<typeof setInterval> | null = null;
  private draining = false;
  public useCesu8 = true;
  public fetchSize = 10000;
  public lastHandshake: HanaServerHandshakeInfo = {};

  constructor(
    serverConfig: IDbConnectionServerConfig,
    databaseName: string | null | undefined,
    poolConfig: HanaPoolConfig,
    useSshTunnel = false
  ) {
    this.serverConfig = serverConfig;
    this.databaseName = databaseName;
    this.poolConfig = poolConfig;
    this.useSshTunnel = useSshTunnel;
    const built = buildHdbClientOptions(serverConfig, databaseName, poolConfig, useSshTunnel);
    this.useCesu8 = built.useCesu8;
    this.fetchSize = built.fetchSize;

    const interval = Math.max(10000, Math.floor((poolConfig.idleTimeout || 60000) / 2));
    this.evictionTimer = setInterval(() => this.evictIdle(), interval);
    if (this.evictionTimer.unref) {
      this.evictionTimer.unref();
    }
  }

  private async createConnection(): Promise<PooledHanaConnection> {
    const { hdbOptions } = buildHdbClientOptions(
      this.serverConfig,
      this.databaseName,
      this.poolConfig,
      this.useSshTunnel
    );
    const client = patchHdbClient(hdb.createClient(hdbOptions));

    const pooled: PooledHanaConnection = {
      client,
      inUse: true,
      lastUsedAt: Date.now(),
      destroyed: false,
      handshake: {},
    };

    // Always attach an error listener so async socket drops do not crash Electron's utility process
    client.on('error', (err: any) => {
      log.warn('SAP HANA socket error:', err?.message || err);
      pooled.destroyed = true;
      this.connections.delete(pooled);
    });
    client.on('close', () => {
      pooled.destroyed = true;
      this.connections.delete(pooled);
    });

    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        try {
          client.destroy();
        } catch {
          // ignore
        }
        reject(new Error(`SAP HANA connection timed out after ${this.poolConfig.connectionTimeout}ms`));
      }, this.poolConfig.connectionTimeout || 30000);

      client.connect((err: any) => {
        clearTimeout(timeout);
        if (err) {
          try {
            client.destroy();
          } catch {
            // ignore
          }
          return reject(err);
        }
        resolve();
      });
    });

    const co = client.connectOptions || {};
    pooled.handshake = {
      connectionId: co.connectionId != null ? String(co.connectionId) : undefined,
      fullVersionString: co.fullVersionString ? String(co.fullVersionString) : undefined,
      cloudVersionString: co.cloudVersionString ? String(co.cloudVersionString) : undefined,
      systemId: co.systemId ? String(co.systemId) : undefined,
    };
    pooled.connectionId = pooled.handshake.connectionId;
    this.lastHandshake = pooled.handshake;
    this.connections.add(pooled);
    return pooled;
  }

  async isConnectionAlive(conn: PooledHanaConnection): Promise<boolean> {
    if (conn.destroyed || conn.client.readyState !== 'connected') {
      return false;
    }
    return await new Promise<boolean>((resolve) => {
      try {
        conn.client.isValid({}, (valid: boolean) => resolve(Boolean(valid)));
      } catch {
        resolve(false);
      }
    });
  }

  async acquire(): Promise<PooledHanaConnection> {
    if (this.draining) {
      throw new Error('SAP HANA connection pool is closed');
    }

    // Reuse an idle live connection if available
    for (const conn of Array.from(this.connections)) {
      if (!conn.inUse) {
        if (conn.destroyed || conn.client.readyState !== 'connected') {
          this.evict(conn);
          continue;
        }
        conn.inUse = true;
        conn.lastUsedAt = Date.now();
        return conn;
      }
    }

    // Open a new connection if under maxConnections
    if (this.connections.size < this.poolConfig.maxConnections) {
      return await this.createConnection();
    }

    // Wait for a connection to be released
    return await new Promise<PooledHanaConnection>((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = this.waiters.findIndex((w) => w.resolve === resolve);
        if (idx >= 0) this.waiters.splice(idx, 1);
        reject(new Error('Timed out waiting for an available SAP HANA connection'));
      }, this.poolConfig.connectionTimeout || 30000);
      this.waiters.push({ resolve, reject, timer });
    });
  }

  release(conn: PooledHanaConnection | null | undefined): void {
    if (!conn) return;
    if (this.draining || conn.destroyed || conn.client.readyState !== 'connected') {
      this.evict(conn);
      return;
    }

    const waiter = this.waiters.shift();
    if (waiter) {
      clearTimeout(waiter.timer);
      conn.inUse = true;
      conn.lastUsedAt = Date.now();
      waiter.resolve(conn);
      return;
    }

    conn.inUse = false;
    conn.lastUsedAt = Date.now();
  }

  evict(conn: PooledHanaConnection | null | undefined): void {
    if (!conn) return;
    conn.destroyed = true;
    conn.inUse = false;
    this.connections.delete(conn);
    try {
      // Use destroy() rather than disconnect() so stuck/running sockets tear down immediately
      conn.client.destroy();
    } catch {
      // ignore
    }
    // Wake a waiter by creating a fresh connection if pool now has room
    if (!this.draining && this.waiters.length > 0 && this.connections.size < this.poolConfig.maxConnections) {
      const waiter = this.waiters.shift();
      if (waiter) {
        clearTimeout(waiter.timer);
        this.createConnection().then(waiter.resolve, waiter.reject);
      }
    }
  }

  private evictIdle(): void {
    const now = Date.now();
    const idleTimeout = this.poolConfig.idleTimeout || 60000;
    for (const conn of Array.from(this.connections)) {
      if (!conn.inUse && now - conn.lastUsedAt > idleTimeout) {
        this.evict(conn);
      }
    }
  }

  async withConnection<T>(fn: (conn: PooledHanaConnection) => Promise<T>): Promise<T> {
    const conn = await this.acquire();
    try {
      return await fn(conn);
    } catch (err: any) {
      if (err?.code === 'EHDBCLOSE' || err?.code === 'ECONNRESET' || conn.destroyed) {
        this.evict(conn);
      }
      throw err;
    } finally {
      if (!conn.destroyed) {
        this.release(conn);
      }
    }
  }

  /**
   * Execute a single SQL statement (optionally parameterized) on a specific connection.
   * Handles SELECT, DML, DDL, EXPLAIN, COMMIT/ROLLBACK/SAVEPOINT, and CALL procedures.
   */
  async executeOnConnection(
    conn: PooledHanaConnection,
    sql: string,
    params?: any[],
    options: { maxLobBytes?: number } = {}
  ): Promise<HanaRawExecutionResult> {
    const maxLobBytes = options.maxLobBytes ?? DEFAULT_MAX_LOB_BYTES;
    const execOptions = {
      autoFetch: false,
      rowsAsArray: true,
      fetchSize: this.fetchSize,
    };

    let preparedStatement: any = null;
    try {
      const rawArgs: any[] = await new Promise((resolve, reject) => {
        if (params && params.length > 0) {
          conn.client.prepare(sql, (prepErr: any, statement: any) => {
            if (prepErr) return reject(prepErr);
            preparedStatement = statement;
            statement.execute(params, execOptions, (execErr: any, ...results: any[]) => {
              if (execErr) return reject(execErr);
              resolve(results);
            });
          });
        } else {
          conn.client.execute(sql, execOptions, (execErr: any, ...results: any[]) => {
            if (execErr) return reject(execErr);
            resolve(results);
          });
        }
      });

      if (!rawArgs.length || rawArgs[0] === undefined || rawArgs[0] === null) {
        return { columns: [], rows: [], affectedRows: 0 };
      }

      // DML / EXPLAIN / COMMIT / ROLLBACK / SAVEPOINT
      if (typeof rawArgs[0] === 'number' || Array.isArray(rawArgs[0])) {
        return { columns: [], rows: [], affectedRows: normalizeRowsAffected(rawArgs[0]) };
      }

      // SELECT returning a ResultSet (has createArrayStream + metadata)
      if (typeof rawArgs[0]?.createArrayStream === 'function') {
        return await fetchResultSet(rawArgs[0], this.useCesu8, maxLobBytes);
      }

      // CALL procedure: arg0 = outputParams object, arg1..N = ResultSet(s)
      const outputParams = rawArgs[0];
      const resultSets = rawArgs.slice(1).filter((r) => r && typeof r.createArrayStream === 'function');
      if (resultSets.length > 0) {
        // Return first result set and close any extra result sets cleanly
        try {
          return await fetchResultSet(resultSets[0], this.useCesu8, maxLobBytes);
        } finally {
          for (let i = 1; i < resultSets.length; i++) {
            if (!resultSets[i].closed) {
              await new Promise<void>((resolve) => resultSets[i].close(() => resolve()));
            }
          }
        }
      }

      if (outputParams && typeof outputParams === 'object') {
        const keys = Object.keys(outputParams);
        if (keys.length > 0) {
          const columns: HanaColumnMeta[] = keys.map((k) => ({
            name: k,
            dataType: HanaTypeCode.NVARCHAR,
            typeName: 'NVARCHAR',
          }));
          const row = await Promise.all(
            keys.map(async (k) => {
              const v = outputParams[k];
              if (isLobObject(v)) {
                const buf = await readLobWithCap(v, maxLobBytes);
                return decodeTextLob(buf, this.useCesu8);
              }
              return v;
            })
          );
          return { columns, rows: [row], affectedRows: 0 };
        }
      }

      return { columns: [], rows: [], affectedRows: 0 };
    } finally {
      if (preparedStatement && !preparedStatement.droped) {
        await new Promise<void>((resolve) => {
          try {
            preparedStatement.drop(() => resolve());
          } catch {
            resolve();
          }
        });
      }
    }
  }

  /**
   * Two-tier cancellation:
   * 1. Try graceful ALTER SYSTEM CANCEL WORK IN SESSION '<id>' via a separate connection (works with SESSION ADMIN).
   * 2. Fall back to destroying the active socket immediately (handles SQL 258 for non-admin users or timeouts).
   */
  async cancelConnection(conn: PooledHanaConnection): Promise<{ destroyed: boolean }> {
    const connId = conn.connectionId;
    if (connId) {
      let cancelConn: PooledHanaConnection | null = null;
      try {
        cancelConn = await Promise.race([
          this.createConnection(),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Cancel connect timeout')), 3000)),
        ]);
        const safeId = connId.replaceAll(/'/g, "''");
        await Promise.race([
          this.executeOnConnection(cancelConn, `ALTER SYSTEM CANCEL WORK IN SESSION '${safeId}'`),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Cancel statement timeout')), 3000)),
        ]);
        this.evict(cancelConn);
        return { destroyed: false };
      } catch (err: any) {
        log.debug('Graceful HANA cancel unavailable, falling back to socket destroy:', err?.message || err);
        if (cancelConn) this.evict(cancelConn);
      }
    }

    this.evict(conn);
    return { destroyed: true };
  }

  async drain(): Promise<void> {
    this.draining = true;
    if (this.evictionTimer) {
      clearInterval(this.evictionTimer);
      this.evictionTimer = null;
    }
    while (this.waiters.length > 0) {
      const waiter = this.waiters.shift();
      if (waiter) {
        clearTimeout(waiter.timer);
        waiter.reject(new Error('SAP HANA connection pool closed'));
      }
    }
    for (const conn of Array.from(this.connections)) {
      this.evict(conn);
    }
  }
}
