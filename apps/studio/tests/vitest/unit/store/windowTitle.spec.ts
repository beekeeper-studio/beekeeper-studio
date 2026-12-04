import { describe, it, expect, vi, beforeEach } from 'vitest'
import Vue from 'vue'
import store from '@/store'

describe('window title and the active database', () => {
  const setWindowTitle = vi.fn()
  const lastTitle = () => setWindowTitle.mock.calls.at(-1)?.[0]

  function connectedTo(config: Record<string, any>) {
    store.commit('newConnection', { connectionType: 'postgresql', host: 'localhost', port: 5432, ...config })
  }

  beforeEach(() => {
    setWindowTitle.mockClear()
    ;(window as any).main = { setWindowTitle }
    Vue.prototype.$util = { send: async () => undefined }
    Object.assign(store.state.connection, {
      listDatabases: async () => ['first', 'second'],
      listTables: async () => [],
      listViews: async () => [],
      listMaterializedViews: async () => [],
      listRoutines: async () => [],
      listSchemas: async () => [],
    })
  })

  it('shows the selected database in place of the default one', async () => {
    connectedTo({ defaultDatabase: 'first' })

    await store.dispatch('changeDatabase', 'second')

    expect(lastTitle()).toContain('localhost:5432/second - Beekeeper Studio')
    expect(store.state.windowTitle).toBe(lastTitle())
  })

  it('adds the selected database when the connection had no default', async () => {
    connectedTo({ defaultDatabase: null })

    await store.dispatch('changeDatabase', 'second')

    expect(lastTitle()).toContain('localhost:5432/second - Beekeeper Studio')
  })

  it('adds the selected database after a custom connection name', async () => {
    connectedTo({ name: 'Production', defaultDatabase: 'first' })

    await store.dispatch('changeDatabase', 'second')
    expect(lastTitle()).toContain('Production (second) - Beekeeper Studio')

    await store.dispatch('changeDatabase', 'first')
    expect(lastTitle()).toContain('Production - Beekeeper Studio')
  })

  it('drops the database when the namespace changes', async () => {
    connectedTo({ connectionType: 'surrealdb', defaultDatabase: 'first' })

    await store.dispatch('changeNamespace', 'other')

    expect(lastTitle()).toContain('localhost:5432 - Beekeeper Studio')
  })
})
