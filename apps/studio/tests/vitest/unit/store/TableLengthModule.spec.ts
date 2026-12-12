import { beforeEach, describe, expect, it } from 'vitest';
import store from '@/store';
import { tableLengthKey } from '@/store/modules/TableLengthModule';

describe('TableLengthModule', () => {
  const usersTable = { name: 'users', schema: 'public', entityType: 'table' };
  const usersView = { name: 'users', schema: 'public', entityType: 'view' };

  function getCachedEntry(target: { name?: string; schema?: string; entityType?: string }) {
    const key = tableLengthKey(target, store.state.database, store.state.namespace);
    return key ? store.state.tableLengths?.counts[key] ?? null : null;
  }

  beforeEach(async () => {
    store.commit('clearConnection');
    store.commit('database', 'app_db');
    store.commit('namespace', null);
    await store.dispatch('tableLengths/clear');
  });

  it('builds distinct keys across database, namespace, schema, entityType, and table', () => {
    const k1 = tableLengthKey(usersTable, 'db1', null);
    const k2 = tableLengthKey(usersTable, 'db2', null);
    const k3 = tableLengthKey(usersView, 'db1', null);
    const k4 = tableLengthKey({ name: 'a::b', schema: 'c' }, 'db1', null);
    const k5 = tableLengthKey({ name: 'b', schema: 'c::a' }, 'db1', null);

    expect(k1).not.toBeNull();
    expect(k1).not.toBe(k2);
    expect(k1).not.toBe(k3);
    expect(k4).not.toBe(k5);
    expect(tableLengthKey(null, 'db1', null)).toBeNull();
  });

  it('stores, reads, and invalidates table row counts', async () => {
    expect(getCachedEntry(usersTable)).toBeNull();

    await store.dispatch('tableLengths/setCount', { table: usersTable, count: 420 });
    const entry = getCachedEntry(usersTable);
    expect(entry?.count).toBe(420);
    expect(typeof entry?.fetchedAt).toBe('number');
    expect(getCachedEntry(usersView)).toBeNull();

    await store.dispatch('tableLengths/invalidate', usersTable);
    expect(getCachedEntry(usersTable)).toBeNull();
  });

  it('clears cached counts on clearConnection', async () => {
    await store.dispatch('tableLengths/setCount', { table: usersTable, count: 99 });
    expect(getCachedEntry(usersTable)?.count).toBe(99);

    store.commit('clearConnection');
    expect(getCachedEntry(usersTable)).toBeNull();
  });

  it('tracks in-flight fetches with ref-counting and resets on clearConnection', () => {
    const key = tableLengthKey(usersTable, store.state.database, store.state.namespace)!;
    expect(store.state.tableLengths?.fetching[key]).toBeUndefined();

    store.commit('tableLengths/startFetch', key);
    store.commit('tableLengths/startFetch', key);
    expect(store.state.tableLengths?.fetching[key]).toBe(2);

    store.commit('tableLengths/endFetch', key);
    expect(store.state.tableLengths?.fetching[key]).toBe(1);

    store.commit('tableLengths/endFetch', key);
    expect(store.state.tableLengths?.fetching[key]).toBeUndefined();

    store.commit('tableLengths/startFetch', key);
    store.commit('clearConnection');
    expect(store.state.tableLengths?.fetching).toEqual({});
  });

  it('invalidates only entries in the dropped schema for the active database', async () => {
    const otherSchemaTable = { name: 'orders', schema: 'analytics', entityType: 'table' };
    await store.dispatch('tableLengths/setCount', { table: usersTable, count: 10 });
    await store.dispatch('tableLengths/setCount', { table: usersView, count: 20 });
    await store.dispatch('tableLengths/setCount', { table: otherSchemaTable, count: 30 });

    store.commit('database', 'other_db');
    await store.dispatch('tableLengths/setCount', { table: usersTable, count: 40 });

    store.commit('database', 'app_db');
    await store.dispatch('tableLengths/invalidateSchema', 'public');

    expect(getCachedEntry(usersTable)).toBeNull();
    expect(getCachedEntry(usersView)).toBeNull();
    expect(getCachedEntry(otherSchemaTable)?.count).toBe(30);

    store.commit('database', 'other_db');
    expect(getCachedEntry(usersTable)?.count).toBe(40);
  });
});
