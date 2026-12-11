import Vue from 'vue';
import { Module } from 'vuex';
import type { TableRelation } from '@beekeeperstudio/ui-kit';
import { TableKey } from '@/shared/lib/dialects/models';
import { State as RootState } from '../index';

export interface TableRelationsTarget {
  name: string;
  schema?: string;
}

export interface TableRelationsState {
  relations: Record<string, TableRelation[]>;
}

const asArray = (columns: string | string[]) => (Array.isArray(columns) ? columns : [columns]);

/** Engines without named constraints (SQLite) report a numeric id instead. */
const constraintName = (name?: string) => (name && !/^\d+$/.test(name) ? name : undefined);

/**
 * Converts the foreign keys leaving and entering a table into relations for
 * the editor's JOIN completion. A self-referencing key shows up in both lists
 * and is kept once.
 */
export function toTableRelations(outgoing: TableKey[], incoming: TableKey[]): TableRelation[] {
  const seen = new Set<string>();
  const relations: TableRelation[] = [];
  for (const key of [...outgoing, ...incoming]) {
    const relation: TableRelation = {
      constraintName: constraintName(key.constraintName),
      fromSchema: key.fromSchema,
      fromTable: key.fromTable,
      fromColumns: asArray(key.fromColumn),
      toSchema: key.toSchema,
      toTable: key.toTable,
      toColumns: asArray(key.toColumn),
    };
    const id = JSON.stringify(relation);
    if (seen.has(id)) continue;
    seen.add(id);
    relations.push(relation);
  }
  return relations;
}

/** Builds a cache key scoped to database, namespace, schema and table name. */
export function tableRelationsKey(
  table: TableRelationsTarget,
  database?: string | null,
  namespace?: string | null,
): string {
  return JSON.stringify([database ?? '', namespace ?? '', table.schema ?? '', table.name]);
}

/**
 * Requests in flight, shared by concurrent fetches of the same table. Keyed
 * by the cache object, so clearing the cache (including `clearConnection`,
 * which replaces it) also drops requests started before the clear.
 */
const inFlight = new WeakMap<object, Map<string, Promise<TableRelation[]>>>();

function requestsFor(cache: object) {
  if (!inFlight.has(cache)) inFlight.set(cache, new Map());
  return inFlight.get(cache);
}

export const TableRelationsModule: Module<TableRelationsState, RootState> = {
  namespaced: true,
  state: () => ({
    relations: {},
  }),
  mutations: {
    setRelations(state, { key, relations }: { key: string; relations: TableRelation[] }) {
      Vue.set(state.relations, key, relations);
    },
    clearAll(state) {
      state.relations = {};
    },
  },
  actions: {
    async fetch({ state, commit, rootState }, table: TableRelationsTarget): Promise<TableRelation[]> {
      const key = tableRelationsKey(table, rootState.database, rootState.namespace);
      const cache = state.relations;
      if (cache[key]) return cache[key];
      const requests = requestsFor(cache);
      if (requests.has(key)) return requests.get(key);

      const request = Promise.all([
        rootState.connection.getTableKeys(table.name, table.schema),
        rootState.connection.getIncomingKeys(table.name, table.schema),
      ])
        .then(([outgoing, incoming]) => {
          const relations = toTableRelations(outgoing || [], incoming || []);
          if (state.relations === cache) commit('setRelations', { key, relations });
          return relations;
        })
        .finally(() => requests.delete(key));
      requests.set(key, request);
      return request;
    },
    clear({ commit }) {
      commit('clearAll');
    },
  },
};
