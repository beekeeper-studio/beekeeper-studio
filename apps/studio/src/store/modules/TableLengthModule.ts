import Vue from 'vue';
import { Module } from 'vuex';
import { State as RootState } from '../index';

export interface TableLengthTarget {
  name?: string;
  schema?: string;
  entityType?: string;
}

export interface TableLengthEntry {
  count: number;
  fetchedAt: number;
}

export interface TableLengthState {
  counts: Record<string, TableLengthEntry>;
  fetching: Record<string, number>;
}

/** Builds a cache key scoped to database, namespace, schema, entity type, and table name. */
export function tableLengthKey(
  table: TableLengthTarget | null | undefined,
  database?: string | null,
  namespace?: string | null,
): string | null {
  if (!table?.name) return null;
  return JSON.stringify([
    database ?? '',
    namespace ?? '',
    table.schema ?? '',
    table.entityType ?? '',
    table.name,
  ]);
}

let nextStamp = 1;

export const TableLengthModule: Module<TableLengthState, RootState> = {
  namespaced: true,
  state: () => ({
    counts: {},
    fetching: {},
  }),
  mutations: {
    setEntry(state, { key, count }: { key: string; count: number }) {
      Vue.set(state.counts, key, {
        count,
        fetchedAt: nextStamp++,
      });
    },
    removeEntry(state, key: string) {
      Vue.delete(state.counts, key);
    },
    removeSchemaEntries(state, { database, namespace, schema }: { database: string; namespace: string; schema: string }) {
      const prefix = JSON.stringify([database, namespace, schema]).slice(0, -1) + ',';
      for (const key of Object.keys(state.counts)) {
        if (key.startsWith(prefix)) {
          Vue.delete(state.counts, key);
        }
      }
    },
    startFetch(state, key: string) {
      Vue.set(state.fetching, key, (state.fetching[key] ?? 0) + 1);
    },
    endFetch(state, key: string) {
      const current = state.fetching[key] ?? 0;
      if (current <= 1) {
        Vue.delete(state.fetching, key);
      } else {
        Vue.set(state.fetching, key, current - 1);
      }
    },
    clearAll(state) {
      state.counts = {};
      state.fetching = {};
    },
  },
  actions: {
    setCount({ commit, rootState }, { table, count }: { table: TableLengthTarget | null | undefined; count: number }) {
      const key = tableLengthKey(table, rootState.database, rootState.namespace);
      if (!key) return;
      commit('setEntry', { key, count });
    },
    invalidate({ commit, rootState }, table: TableLengthTarget | null | undefined) {
      const key = tableLengthKey(table, rootState.database, rootState.namespace);
      if (!key) return;
      commit('removeEntry', key);
    },
    invalidateSchema({ commit, rootState }, schema: string | null | undefined) {
      if (!schema) return;
      commit('removeSchemaEntries', {
        database: rootState.database ?? '',
        namespace: rootState.namespace ?? '',
        schema,
      });
    },
    clear({ commit }) {
      commit('clearAll');
    },
  },
};
