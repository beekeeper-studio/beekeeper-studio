import { BeeCursor, TableColumn } from '@/lib/db/models';
import {
  HanaColumnMeta,
  HanaPool,
  mapResultSetMetadata,
  normalizeRowValues,
  PooledHanaConnection,
} from './HanaPool';

interface HanaCursorOptions {
  pool: HanaPool;
  query: string;
  params: any[];
  chunkSize: number;
}

export class HanaCursor extends BeeCursor {
  private readonly options: HanaCursorOptions;
  private conn: PooledHanaConnection | null = null;
  private statement: any = null;
  private resultSet: any = null;
  private stream: NodeJS.ReadableStream | null = null;
  private colMeta: HanaColumnMeta[] = [];
  private buffer: any[][] = [];
  private ended = false;
  private streamError: any = null;
  private pendingResolve: ((rows: any[][]) => void) | null = null;
  private pendingReject: ((err: any) => void) | null = null;
  private closed = false;

  constructor(options: HanaCursorOptions) {
    super(options.chunkSize);
    this.options = options;
  }

  get columns(): TableColumn[] | null {
    if (!this.colMeta.length) return null;
    return this.colMeta.map((c) => ({
      columnName: c.name,
      dataType: c.typeName,
      schemaName: c.schemaName,
      tableName: c.tableName,
    }));
  }

  async start(): Promise<void> {
    this.conn = await this.options.pool.acquire();
    const execOptions = {
      autoFetch: false,
      rowsAsArray: true,
      fetchSize: Math.min(Math.max(this.chunkSize, 1000), 32767),
    };

    try {
      const rs = await new Promise<any>((resolve, reject) => {
        if (this.options.params && this.options.params.length > 0) {
          this.conn.client.prepare(this.options.query, (prepErr: any, stmt: any) => {
            if (prepErr) return reject(prepErr);
            this.statement = stmt;
            stmt.execute(this.options.params, execOptions, (execErr: any, resultSet: any) => {
              if (execErr) return reject(execErr);
              resolve(resultSet);
            });
          });
        } else {
          this.conn.client.execute(this.options.query, execOptions, (execErr: any, resultSet: any) => {
            if (execErr) return reject(execErr);
            resolve(resultSet);
          });
        }
      });

      if (!rs || typeof rs.createArrayStream !== 'function') {
        this.ended = true;
        return;
      }

      this.resultSet = rs;
      this.colMeta = mapResultSetMetadata(rs.metadata || []);
      const stream = rs.createArrayStream(Math.max(1, this.chunkSize));
      this.stream = stream;
      stream.pause();

      stream.on('data', async (batch: any[][]) => {
        stream.pause();
        try {
          for (const rawRow of batch) {
            const normalized = await normalizeRowValues(rawRow, this.colMeta, this.options.pool.useCesu8, Infinity);
            this.buffer.push(normalized);
          }
          this.flushPending();
        } catch (err) {
          this.streamError = err;
          this.flushPending();
        }
      });

      stream.once('error', (err: any) => {
        this.streamError = err;
        this.ended = true;
        this.flushPending();
      });

      stream.once('end', () => {
        this.ended = true;
        this.flushPending();
      });
    } catch (err) {
      await this.cancel();
      throw err;
    }
  }

  private flushPending(): void {
    if (!this.pendingResolve || !this.pendingReject) return;

    if (this.streamError) {
      const reject = this.pendingReject;
      this.pendingResolve = null;
      this.pendingReject = null;
      reject(this.streamError);
      return;
    }

    if (this.buffer.length >= this.chunkSize || this.ended) {
      const resolve = this.pendingResolve;
      this.pendingResolve = null;
      this.pendingReject = null;
      const chunk = this.buffer.splice(0, this.chunkSize);
      resolve(chunk);
      return;
    }

    if (this.stream && !this.ended) {
      this.stream.resume();
    }
  }

  async read(): Promise<any[][]> {
    if (this.streamError) {
      throw this.streamError;
    }
    if (this.buffer.length >= this.chunkSize) {
      return this.buffer.splice(0, this.chunkSize);
    }
    if (this.ended) {
      return this.buffer.splice(0, this.chunkSize);
    }

    return await new Promise<any[][]>((resolve, reject) => {
      this.pendingResolve = resolve;
      this.pendingReject = reject;
      this.stream?.resume();
    });
  }

  async cancel(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.ended = true;

    if (this.resultSet && typeof this.resultSet.pause === 'function') {
      try {
        this.resultSet.pause();
      } catch {
        // ignore
      }
    }

    if (this.stream) {
      this.stream.pause();
      this.stream.removeAllListeners();
      this.stream = null;
    }

    if (this.resultSet && !this.resultSet.closed) {
      await new Promise<void>((resolve) => {
        try {
          this.resultSet.close(() => resolve());
        } catch {
          resolve();
        }
      });
    }
    this.resultSet = null;

    if (this.statement && !this.statement.droped) {
      await new Promise<void>((resolve) => {
        try {
          this.statement.drop(() => resolve());
        } catch {
          resolve();
        }
      });
    }
    this.statement = null;

    if (this.conn) {
      this.options.pool.release(this.conn);
      this.conn = null;
    }
  }
}
