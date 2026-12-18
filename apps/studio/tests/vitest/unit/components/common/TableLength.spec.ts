import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Vue from 'vue';
import { shallowMount } from '@vue/test-utils';
import TableLength from '@/components/common/TableLength.vue';
import store from '@/store';
import { tableLengthKey } from '@/store/modules/TableLengthModule';
import { createConfig } from '@tests/vitest/integration/utils/config';

const flushPromises = async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await Vue.nextTick();
};

function getCachedEntry(target: { name?: string; schema?: string; entityType?: string }) {
  const key = tableLengthKey(target, store.state.database, store.state.namespace);
  return key ? store.state.tableLengths?.counts[key] ?? null : null;
}

describe('TableLength.vue', () => {
  const table = { name: 'orders', schema: 'public', entityType: 'table' };
  let getTableLength: ReturnType<typeof vi.fn>;
  let getFilteredDataCount: ReturnType<typeof vi.fn>;
  let getQueryForFilter: ReturnType<typeof vi.fn>;
  const wrappers: Array<ReturnType<typeof shallowMount>> = [];

  function mountTableLength({
    filters = [],
    autoFetchRowCount = false,
  }: {
    filters?: unknown;
    autoFetchRowCount?: boolean;
  } = {}) {
    const $bksConfig = createConfig();
    $bksConfig.ui.tableTable.autoFetchRowCount = autoFetchRowCount;

    const wrapper = shallowMount(TableLength, {
      store,
      propsData: {
        table,
        filters,
      },
      directives: {
        tooltip: () => {},
      },
      mocks: {
        $bksConfig,
      },
    });
    wrappers.push(wrapper);
    return wrapper;
  }

  afterEach(() => {
    wrappers.splice(0).forEach((wrapper) => wrapper.destroy());
  });

  beforeEach(async () => {
    getTableLength = vi.fn().mockResolvedValue(1234);
    getFilteredDataCount = vi.fn().mockResolvedValue(12);
    getQueryForFilter = vi.fn().mockResolvedValue("status = 'open'");

    store.commit('clearConnection');
    store.commit('database', 'main_db');
    store.commit('connected', true);
    store.commit('newConnection', {
      id: 1,
      connectionType: 'postgresql',
      defaultDatabase: 'main_db',
    });
    store.state.connection = {
      getTableLength,
      getFilteredDataCount,
      getQueryForFilter,
    } as any;
    await store.dispatch('tableLengths/clear');
  });

  it('shows Unknown initially when autoFetchRowCount is false and shares fetched count across views with a cached tooltip', async () => {
    const dataView = mountTableLength();
    await Vue.nextTick();

    expect(getTableLength).not.toHaveBeenCalled();
    expect(dataView.text()).toContain('Unknown');

    await dataView.trigger('click');
    await flushPromises();

    expect(getTableLength).toHaveBeenCalledTimes(1);
    expect(dataView.text()).toContain('~1,234');
    expect((dataView.vm as any).hoverTitle).toBe('Approximately 1,234 Records (click to refresh)');

    const structureView = mountTableLength();
    await flushPromises();

    expect(getTableLength).toHaveBeenCalledTimes(1);
    expect(structureView.text()).toContain('~1,234');
    expect((structureView.vm as any).hoverTitle).toBe('Approximately 1,234 Records (cached - click to refresh)');

    getTableLength.mockResolvedValueOnce(1250);
    await structureView.trigger('click');
    await flushPromises();

    expect(getTableLength).toHaveBeenCalledTimes(2);
    expect(structureView.text()).toContain('~1,250');
    expect((structureView.vm as any).hoverTitle).toBe('Approximately 1,250 Records (click to refresh)');
    expect(dataView.text()).toContain('~1,250');
    expect((dataView.vm as any).hoverTitle).toBe('Approximately 1,250 Records (cached - click to refresh)');

    await store.dispatch('tableLengths/invalidate', table);
    await Vue.nextTick();
    expect(dataView.text()).toContain('Unknown');
    expect(structureView.text()).toContain('Unknown');
  });

  it('keeps filtered counts isolated from the shared unfiltered cache', async () => {
    await store.dispatch('tableLengths/setCount', { table, count: 500 });

    const filteredView = mountTableLength({
      filters: [{ field: 'status', type: '=', value: 'open' }],
    });
    await Vue.nextTick();

    expect(filteredView.text()).toContain('Unknown');
    await filteredView.trigger('click');
    await flushPromises();

    expect(getFilteredDataCount).toHaveBeenCalledTimes(1);
    expect(filteredView.text()).toContain('~12');
    expect((filteredView.vm as any).hoverTitle).toBe('Approximately 12 Records (click to refresh)');
    expect(getCachedEntry(table)?.count).toBe(500);

    await filteredView.setProps({ filters: [] });
    await Vue.nextTick();

    expect(filteredView.text()).toContain('~500');
    expect((filteredView.vm as any).hoverTitle).toBe('Approximately 500 Records (cached - click to refresh)');
  });

  it('supports raw SQL string filters without overwriting the shared cache', async () => {
    const filteredView = mountTableLength({ filters: "status = 'open'" });
    await Vue.nextTick();

    await filteredView.trigger('click');
    await flushPromises();

    expect(getFilteredDataCount).toHaveBeenCalledWith('orders', 'public', "status = 'open'");
    expect(filteredView.text()).toContain('~12');
    expect(getCachedEntry(table)).toBeNull();
  });

  it('auto-fetches on mount only when autoFetchRowCount is enabled, unfiltered, and not cached', async () => {
    const autoView = mountTableLength({ autoFetchRowCount: true });
    await flushPromises();

    expect(getTableLength).toHaveBeenCalledTimes(1);
    expect(autoView.text()).toContain('~1,234');

    const secondView = mountTableLength({ autoFetchRowCount: true });
    await flushPromises();

    expect(getTableLength).toHaveBeenCalledTimes(1);
    expect((secondView.vm as any).hoverTitle).toBe('Approximately 1,234 Records (cached - click to refresh)');

    const filteredAutoView = mountTableLength({
      autoFetchRowCount: true,
      filters: "id > 0",
    });
    await flushPromises();
    expect(getTableLength).toHaveBeenCalledTimes(1);
    expect(getFilteredDataCount).not.toHaveBeenCalled();
    expect(filteredAutoView.text()).toContain('Unknown');
  });

  it('ignores stale in-flight responses when switching tables', async () => {
    let resolveFirst!: (val: number) => void;
    getTableLength
      .mockImplementationOnce(() => new Promise<number>((resolve) => { resolveFirst = resolve; }))
      .mockResolvedValueOnce(77);

    const view = mountTableLength({ autoFetchRowCount: true });
    await Vue.nextTick();
    expect(getTableLength).toHaveBeenCalledTimes(1);

    const nextTable = { name: 'customers', schema: 'public', entityType: 'table' };
    await view.setProps({ table: nextTable });
    await flushPromises();

    expect(getTableLength).toHaveBeenCalledTimes(2);
    expect(view.text()).toContain('~77');
    expect(getCachedEntry(nextTable)?.count).toBe(77);

    resolveFirst(999);
    await flushPromises();

    expect(view.text()).toContain('~77');
    expect(getCachedEntry(table)).toBeNull();
  });

  it('deduplicates concurrent auto-fetches across multiple instances for the same table', async () => {
    let resolveCount!: (val: number) => void;
    getTableLength.mockImplementationOnce(() => new Promise<number>((resolve) => { resolveCount = resolve; }));

    const pillA = mountTableLength({ autoFetchRowCount: true });
    const pillB = mountTableLength({ autoFetchRowCount: true });
    await Vue.nextTick();

    expect(getTableLength).toHaveBeenCalledTimes(1);
    expect(pillA.text()).toContain('loading...');
    expect(pillB.text()).toContain('loading...');

    resolveCount(1234);
    await flushPromises();

    expect(pillA.text()).toContain('~1,234');
    expect(pillB.text()).toContain('~1,234');
  });

  it('ignores stale filtered responses on filter changes and auto-fetches unfiltered when cleared', async () => {
    let resolveFirstFilter!: (val: number) => void;
    getFilteredDataCount
      .mockImplementationOnce(() => new Promise<number>((resolve) => { resolveFirstFilter = resolve; }))
      .mockResolvedValueOnce(5);

    const view = mountTableLength({ autoFetchRowCount: true, filters: "status = 'a'" });
    await Vue.nextTick();

    await view.trigger('click');
    await Vue.nextTick();
    expect(view.text()).toContain('loading...');

    await view.setProps({ filters: "status = 'b'" });
    await view.trigger('click');
    await flushPromises();

    expect(view.text()).toContain('~5');

    resolveFirstFilter(999);
    await flushPromises();
    expect(view.text()).toContain('~5');

    let resolveSecondFilter!: (val: number) => void;
    getFilteredDataCount.mockImplementationOnce(() => new Promise<number>((resolve) => { resolveSecondFilter = resolve; }));
    await view.trigger('click');
    await Vue.nextTick();

    await view.setProps({ filters: [] });
    await flushPromises();

    expect(getTableLength).toHaveBeenCalledTimes(1);
    expect(view.text()).toContain('~1,234');

    resolveSecondFilter(42);
    await flushPromises();
    expect(view.text()).toContain('~1,234');
  });

  it('ignores stale in-flight responses when switching database', async () => {
    let resolveMainDb!: (val: number) => void;
    getTableLength
      .mockImplementationOnce(() => new Promise<number>((resolve) => { resolveMainDb = resolve; }))
      .mockResolvedValueOnce(55);

    const view = mountTableLength({ autoFetchRowCount: true });
    await Vue.nextTick();
    expect(getTableLength).toHaveBeenCalledTimes(1);

    store.commit('database', 'other_db');
    await flushPromises();

    expect(getTableLength).toHaveBeenCalledTimes(2);
    expect(view.text()).toContain('~55');
    expect(getCachedEntry(table)?.count).toBe(55);

    resolveMainDb(999);
    await flushPromises();

    expect(view.text()).toContain('~55');
    expect(getCachedEntry(table)?.count).toBe(55);
    const mainDbKey = tableLengthKey(table, 'main_db', null)!;
    expect(store.state.tableLengths?.counts[mainDbKey]).toBeUndefined();
  });
});
