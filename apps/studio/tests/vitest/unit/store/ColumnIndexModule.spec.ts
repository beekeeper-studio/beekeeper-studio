import { describe, expect, it, vi } from 'vitest'
import Vue from 'vue'
import Vuex from 'vuex'
import { ColumnIndexModule } from '@/store/modules/ColumnIndexModule'

Vue.use(Vuex)

const rows = [
  { schemaName: 'public', tableName: 'users', columnName: 'id', dataType: 'integer' },
  { schemaName: 'public', tableName: 'users', columnName: 'email', dataType: 'text' },
]

function makeStore(connectionType: string, executeQuery: (...args: any[]) => any, dialect = connectionType === 'mariadb' ? 'mysql' : connectionType) {
  return new Vuex.Store<any>({
    state: { database: 'db', connectionType, connection: { executeQuery } as any },
    getters: { dialect: () => dialect },
    mutations: { database(state: any, value: string) { state.database = value } },
    modules: { columnIndex: ColumnIndexModule },
  }) as any
}

function deferred() {
  let resolve: (value: any) => void
  const promise = new Promise(done => { resolve = done })
  return { promise, resolve }
}

describe('columnIndex store', () => {
  it.each(['postgresql', 'mysql', 'mariadb'])('loads the index once for %s', async (connectionType) => {
    const executeQuery = vi.fn().mockResolvedValue([{ rows }])
    const store = makeStore(connectionType, executeQuery)

    await store.dispatch('columnIndex/ensureLoaded')
    await store.dispatch('columnIndex/ensureLoaded')

    expect(executeQuery).toHaveBeenCalledTimes(1)
    expect(store.state.columnIndex.status).toBe('ready')
    expect(store.state.columnIndex.index.entries).toHaveLength(2)
  })

  it.each([['cockroachdb', 'postgresql'], ['sqlite', 'sqlite']])('does not query unsupported %s connections', async (connectionType, dialect) => {
    const executeQuery = vi.fn()
    const store = makeStore(connectionType, executeQuery, dialect)

    await store.dispatch('columnIndex/ensureLoaded')

    expect(executeQuery).not.toHaveBeenCalled()
    expect(store.state.columnIndex.status).toBe('idle')
  })

  it('ignores rows that arrive after invalidate', async () => {
    const pending = deferred()
    const store = makeStore('postgresql', vi.fn(() => pending.promise))

    const loading = store.dispatch('columnIndex/ensureLoaded')
    await store.dispatch('columnIndex/invalidate')
    pending.resolve([{ rows }])
    await loading

    expect(store.state.columnIndex.status).toBe('idle')
    expect(store.state.columnIndex.index).toBeNull()
  })

  it('ignores rows that arrive after the database changes', async () => {
    const pending = deferred()
    const store = makeStore('postgresql', vi.fn(() => pending.promise))

    const loading = store.dispatch('columnIndex/ensureLoaded')
    store.commit('database', 'other')
    pending.resolve([{ rows }])
    await loading

    expect(store.state.columnIndex.status).not.toBe('ready')
    expect(store.state.columnIndex.index).toBeNull()
  })

  it('reloads after invalidate', async () => {
    const executeQuery = vi.fn().mockResolvedValue([{ rows }])
    const store = makeStore('postgresql', executeQuery)

    await store.dispatch('columnIndex/ensureLoaded')
    await store.dispatch('columnIndex/invalidate')
    await store.dispatch('columnIndex/ensureLoaded')

    expect(executeQuery).toHaveBeenCalledTimes(2)
    expect(store.state.columnIndex.status).toBe('ready')
  })

  it('reloads when the database changed since the last load', async () => {
    const executeQuery = vi.fn().mockResolvedValue([{ rows }])
    const store = makeStore('postgresql', executeQuery)

    await store.dispatch('columnIndex/ensureLoaded')
    store.commit('database', 'other')
    await store.dispatch('columnIndex/ensureLoaded')

    expect(executeQuery).toHaveBeenCalledTimes(2)
  })

  it('records query errors', async () => {
    const store = makeStore('postgresql', vi.fn().mockRejectedValue(new Error('denied')))

    await store.dispatch('columnIndex/ensureLoaded')

    expect(store.state.columnIndex.status).toBe('error')
    expect(store.state.columnIndex.error).toBe('denied')
  })

  it('handles an empty schema', async () => {
    const store = makeStore('postgresql', vi.fn().mockResolvedValue([{ rows: [] }]))

    await store.dispatch('columnIndex/ensureLoaded')

    expect(store.state.columnIndex.status).toBe('ready')
    expect(store.state.columnIndex.index.entries).toHaveLength(0)
  })
})
