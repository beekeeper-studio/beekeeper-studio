import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import store from '@/store';
import { toTableRelations } from '@/store/modules/TableRelationsModule';
import { TableKey } from '@/shared/lib/dialects/models';

function key(overrides: Partial<TableKey> = {}): TableKey {
  return {
    constraintName: 'orders_customer_fk',
    fromSchema: 'public',
    fromTable: 'orders',
    fromColumn: 'customer_id',
    toSchema: 'public',
    toTable: 'customers',
    toColumn: 'id',
    isComposite: false,
    ...overrides,
  } as TableKey;
}

describe('toTableRelations', () => {
  it('wraps single columns', () => {
    expect(toTableRelations([key()], [])).toEqual([
      {
        constraintName: 'orders_customer_fk',
        fromSchema: 'public',
        fromTable: 'orders',
        fromColumns: ['customer_id'],
        toSchema: 'public',
        toTable: 'customers',
        toColumns: ['id'],
      },
    ]);
  });

  it('keeps composite order', () => {
    const composite = key({
      fromColumn: ['order_id', 'store_id'],
      toColumn: ['id', 'store_id'],
      isComposite: true,
    });
    const [relation] = toTableRelations([composite], []);
    expect(relation.fromColumns).toEqual(['order_id', 'store_id']);
    expect(relation.toColumns).toEqual(['id', 'store_id']);
  });

  it('drops numeric ids engines report instead of constraint names', () => {
    const [relation] = toTableRelations([key({ constraintName: '0' })], []);
    expect(relation.constraintName).toBeUndefined();
  });

  it('dedupes a self-referencing key present in both lists', () => {
    const selfRef = key({
      constraintName: 'employees_manager_fk',
      fromTable: 'employees',
      fromColumn: 'manager_id',
      toTable: 'employees',
      toColumn: 'id',
    });
    expect(toTableRelations([selfRef], [{ ...selfRef }])).toHaveLength(1);
  });
});

describe('TableRelationsModule', () => {
  const connection = store.state.connection as any;
  let outgoing: ReturnType<typeof vi.fn>;
  let incoming: ReturnType<typeof vi.fn>;
  const originalOutgoing = connection.getTableKeys;
  const originalIncoming = connection.getIncomingKeys;

  beforeEach(async () => {
    store.commit('clearConnection');
    store.commit('database', 'app_db');
    await store.dispatch('tableRelations/clear');
    outgoing = vi.fn().mockResolvedValue([key()]);
    incoming = vi.fn().mockResolvedValue([]);
    connection.getTableKeys = outgoing;
    connection.getIncomingKeys = incoming;
  });

  afterEach(() => {
    connection.getTableKeys = originalOutgoing;
    connection.getIncomingKeys = originalIncoming;
  });

  it('fetch caches', async () => {
    const first = await store.dispatch('tableRelations/fetch', { name: 'orders', schema: 'public' });
    const second = await store.dispatch('tableRelations/fetch', { name: 'orders', schema: 'public' });
    expect(first).toHaveLength(1);
    expect(second).toEqual(first);
    expect(outgoing).toHaveBeenCalledTimes(1);
    expect(incoming).toHaveBeenCalledTimes(1);
    expect(outgoing).toHaveBeenCalledWith('orders', 'public');
  });

  it('shares one request between concurrent fetches', async () => {
    await Promise.all([
      store.dispatch('tableRelations/fetch', { name: 'orders', schema: 'public' }),
      store.dispatch('tableRelations/fetch', { name: 'orders', schema: 'public' }),
    ]);
    expect(outgoing).toHaveBeenCalledTimes(1);
  });

  it('does not cache failures', async () => {
    outgoing.mockRejectedValueOnce(new Error('boom'));
    await expect(
      store.dispatch('tableRelations/fetch', { name: 'orders', schema: 'public' })
    ).rejects.toThrow('boom');
    await store.dispatch('tableRelations/fetch', { name: 'orders', schema: 'public' });
    expect(outgoing).toHaveBeenCalledTimes(2);
    expect(incoming).toHaveBeenCalledTimes(2);
  });

  it('does not cache a request that finishes after a clear', async () => {
    let finish: (keys: TableKey[]) => void;
    outgoing.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    const pending = store.dispatch('tableRelations/fetch', { name: 'orders', schema: 'public' });
    await store.dispatch('tableRelations/clear');
    finish([key()]);
    await pending;
    await store.dispatch('tableRelations/fetch', { name: 'orders', schema: 'public' });
    expect(outgoing).toHaveBeenCalledTimes(2);
  });

  it('clearConnection empties the cache', async () => {
    await store.dispatch('tableRelations/fetch', { name: 'orders', schema: 'public' });
    store.commit('clearConnection');
    store.commit('database', 'app_db');
    await store.dispatch('tableRelations/fetch', { name: 'orders', schema: 'public' });
    expect(outgoing).toHaveBeenCalledTimes(2);
  });
});
