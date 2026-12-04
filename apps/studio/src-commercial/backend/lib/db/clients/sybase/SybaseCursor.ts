import type { Execution, PooledConnection, ResultEvent } from 'sybase-ase-node';
import { BeeCursor, TableColumn } from '@/lib/db/models';

/**
 * Reads a query's rows in chunks over a connection of its own (exports).
 * The driver applies backpressure: while rows wait here unread, it stops
 * reading from the server.
 */
export class SybaseCursor extends BeeCursor {
  private execution: Execution<unknown[]> | null = null;
  private iterator: AsyncIterator<ResultEvent<unknown[]>> | null = null;
  private resultColumns: TableColumn[] | null = null;
  private done = false;

  constructor(
    private conn: PooledConnection,
    private query: string,
    chunkSize: number,
  ) {
    super(chunkSize);
  }

  get columns(): TableColumn[] | null {
    return this.resultColumns;
  }

  async start(): Promise<void> {
    this.execution = this.conn.execute<unknown[]>(this.query, [], { rowMode: 'array' });
    this.iterator = this.execution[Symbol.asyncIterator]();
  }

  async read(): Promise<any[][]> {
    if (this.done) return [];
    const rows: any[][] = [];
    try {
      while (rows.length < this.chunkSize) {
        const next = await this.iterator.next();
        if (next.done) {
          await this.finish();
          break;
        }
        const event = next.value;
        if (event.kind === 'columns' && !this.resultColumns) {
          this.resultColumns = event.columns.map((c) => ({ columnName: c.name, dataType: c.type }));
        } else if (event.kind === 'row') {
          rows.push(event.row as any[]);
        }
      }
    } catch (err) {
      await this.finish();
      throw err;
    }
    return rows;
  }

  async cancel(): Promise<void> {
    if (this.done) return;
    await this.execution?.cancel();
    await this.finish();
  }

  private async finish() {
    if (this.done) return;
    this.done = true;
    await this.conn.release().catch(() => undefined);
  }
}
