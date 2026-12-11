import { BeeCursor, TableColumn } from "@/lib/db/models";
import type { Connection, Cursor, Pool } from 'better-db2';
import rawLog from '@bksLogger';

const log = rawLog.scope('db2:cursor');

/**
 * Reads a query in chunks for exports and "download table": a server cursor
 * on a connection of its own, fetched one block at a time as rows are read.
 */
export class Db2Cursor extends BeeCursor {
  private conn?: Connection
  private cursor?: Cursor
  private buffer: unknown[][] = []
  private done = false

  constructor(
    private pool: Pool,
    private query: string,
    private params: unknown[],
    chunkSize: number,
  ) {
    super(chunkSize)
  }

  get columns(): TableColumn[] | null {
    if (!this.cursor) return null
    return this.cursor.columns.map((c) => ({ columnName: c.name, dataType: c.typeName }))
  }

  async start(): Promise<void> {
    this.conn = await this.pool.acquire()
    try {
      this.cursor = await this.conn.cursor(this.query, this.params, { rowMode: 'array' })
    } catch (err) {
      this.release()
      throw err
    }
  }

  async read(): Promise<any[][]> {
    while (!this.done && this.buffer.length < this.chunkSize) {
      const rows = await this.cursor.nextRows()
      if (rows.length === 0) {
        this.done = true
        this.release()
      } else {
        this.buffer.push(...(rows as unknown[][]))
      }
    }
    return this.buffer.splice(0, this.chunkSize)
  }

  async cancel(): Promise<void> {
    this.done = true
    this.buffer = []
    try {
      await this.cursor?.close()
    } catch (err) {
      log.warn('closing the cursor failed', err)
    } finally {
      this.release()
    }
  }

  private release() {
    if (!this.conn) return
    this.pool.release(this.conn)
    this.conn = undefined
  }
}
