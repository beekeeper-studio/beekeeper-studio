import { Module } from 'vuex'
import { buildColumnIndexQuery, ColumnSearchRequests, supportsColumnSearch } from '@/lib/db/columnSearch'
import { columnIndexItems, prepareIndex, PreparedIndex } from './SearchModule'
import { State as RootState } from '../index'

export type ColumnIndexStatus = 'idle' | 'loading' | 'ready' | 'error'

export interface ColumnIndexState {
  status: ColumnIndexStatus
  index: PreparedIndex | null
  error: string | null
  connection: unknown
  database: string | null
  requests: ColumnSearchRequests
}

/**
 * Every column of the current database, loaded once for Quick Search and kept
 * until the schema, database or connection changes.
 */
export const ColumnIndexModule: Module<ColumnIndexState, RootState> = {
  namespaced: true,
  state: () => ({
    status: 'idle',
    index: null,
    error: null,
    connection: null,
    database: null,
    requests: new ColumnSearchRequests(),
  }),
  mutations: {
    loading(state, { connection, database }) {
      state.status = 'loading'
      state.index = null
      state.error = null
      state.connection = connection
      state.database = database
    },
    ready(state, index: PreparedIndex) {
      state.status = 'ready'
      // frozen: Vue must not make ~20k entries reactive
      state.index = Object.freeze(index)
    },
    error(state, error: string) {
      state.status = 'error'
      state.error = error
    },
    reset(state) {
      state.requests.invalidate()
      state.status = 'idle'
      state.index = null
      state.error = null
      state.connection = null
      state.database = null
    },
  },
  actions: {
    async ensureLoaded({ state, rootState, rootGetters, commit }) {
      const { connection, database, connectionType } = rootState
      if (!supportsColumnSearch(connectionType)) return
      const sameTarget = state.connection === connection && state.database === database
      if (sameTarget && (state.status === 'loading' || state.status === 'ready')) return

      const sql = buildColumnIndexQuery(rootGetters.dialect)
      if (!sql) return
      const isCurrent = () => connection === rootState.connection && database === rootState.database

      commit('loading', { connection, database })
      try {
        const result = await state.requests.run(() => connection.executeQuery(sql))
        if (result && isCurrent()) {
          commit('ready', prepareIndex(columnIndexItems(result[0]?.rows || [])))
        }
      } catch (error) {
        if (isCurrent()) commit('error', error instanceof Error ? error.message : String(error))
      }
    },
    invalidate({ commit }) {
      commit('reset')
    },
  },
}
