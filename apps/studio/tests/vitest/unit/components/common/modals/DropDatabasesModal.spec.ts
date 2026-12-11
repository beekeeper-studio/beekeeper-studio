import { createLocalVue, mount } from '@vue/test-utils'
import Vuex from 'vuex'
import { describe, expect, it, vi } from 'vitest'
import DropDatabasesModal from '@/components/common/modals/DropDatabasesModal.vue'
import { ConnectionTypes } from '@/lib/db/types'
import { getDialectDataForConnectionType } from '@shared/lib/dialects'

function mountModal(overrides: Record<string, any> = {}) {
  const localVue = createLocalVue()
  localVue.use(Vuex)
  const session = { id: 'connection-1' }
  const connection = {
    dropDatabases: vi.fn().mockResolvedValue([{ name: 'app' }]),
    listDatabases: vi.fn().mockResolvedValue(['current'])
  }
  const state = {
    connection,
    connectionType: 'mysql',
    database: 'current',
    connected: true,
    usedConfig: session,
    databaseList: ['current', 'app'],
    ...overrides.state
  }
  const store = new Vuex.Store({
    state,
    mutations: {
      databaseList: vi.fn((vuexState, names) => { vuexState.databaseList = names })
    }
  })
  const mocks = {
    $confirm: vi.fn().mockResolvedValue(true),
    $modal: { show: vi.fn(), hide: vi.fn() },
    $noty: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
    registerHandlers: vi.fn(),
    unregisterHandlers: vi.fn(),
    ...overrides.mocks
  }
  const wrapper = mount(DropDatabasesModal as any, {
    localVue, store, mocks,
    stubs: {
      ErrorAlert: true,
      BaseModal: { render(h) { return h('div', this.$slots.default) } }
    }
  })
  return { wrapper, store, connection, mocks }
}

describe('DropDatabasesModal', () => {
  it('declares drop capability for supported connection types', () => {
    const supportedTypes = [
      'mysql', 'mariadb', 'tidb', 'starrocks', 'postgresql', 'cockroachdb',
      'greengage', 'sqlserver', 'redshift', 'clickhouse', 'snowflake'
    ]
    const connectionTypeValues = ConnectionTypes.map(({ value }) => value)

    for (const connectionType of supportedTypes) {
      expect(connectionTypeValues, connectionType).toContain(connectionType)
      const dialectData = getDialectDataForConnectionType(connectionType)
      expect(dialectData, connectionType).not.toBeNull()
      expect(dialectData?.disabledFeatures?.dropDatabase, connectionType).not.toBe(true)
    }
    expect(getDialectDataForConnectionType('redis')?.disabledFeatures?.dropDatabase).toBe(true)
  })

  it('excludes protected databases for each supported connection type', () => {
    const protectedNames: Record<string, string[]> = {
      mysql: ['mysql', 'information_schema', 'performance_schema', 'sys'],
      mariadb: ['mysql', 'information_schema', 'performance_schema', 'sys'],
      tidb: ['mysql', 'information_schema', 'performance_schema', 'sys'],
      starrocks: ['mysql', 'information_schema', 'performance_schema', 'sys'],
      postgresql: ['template0', 'template1'],
      cockroachdb: ['system'],
      greengage: ['template0', 'template1'],
      sqlserver: ['master', 'model', 'msdb', 'tempdb'],
      redshift: ['dev', 'padb_harvest', 'template0', 'template1', 'sys:internal'],
      clickhouse: ['system', 'information_schema'],
      snowflake: ['snowflake']
    }

    const { wrapper } = mountModal()
    for (const [connectionType, names] of Object.entries(protectedNames)) {
      const rows = (wrapper.vm as any).databaseRows(
        [...names.map(name => name.toUpperCase()), 'app'], null, connectionType
      )
      expect(rows.map(({ name }) => name), connectionType).toEqual(['app'])
    }
    wrapper.destroy()
  })

  it('keeps the current database visible but disabled and never selected', async () => {
    const { wrapper, mocks } = mountModal()
    const vm = wrapper.vm as any
    vm.open()
    await vm.$nextTick()

    expect(vm.databases.map(({ name }) => name)).toEqual(['current', 'app'])
    expect(vm.databases[0].checked).toBe(false)
    expect(wrapper.find('input#drop-db-0').attributes('disabled')).toBe('disabled')
    expect(vm.selectedDatabases).toEqual([])
    vm.databases[0].checked = true
    expect(vm.selectedDatabases.map(({ name }) => name)).toEqual([])
    vm.databases[0].checked = false
    await vm.drop()
    expect(mocks.$confirm).not.toHaveBeenCalled()
    expect(vm.databases[0].checked).toBe(false)
    wrapper.destroy()
  })

  it('returns without confirmation for an empty selection', async () => {
    const { wrapper, mocks, connection } = mountModal()
    const vm = wrapper.vm as any
    vm.open()
    await vm.drop()
    expect(mocks.$confirm).not.toHaveBeenCalled()
    expect(connection.dropDatabases).not.toHaveBeenCalled()
    wrapper.destroy()
  })

  it('deletes selected databases and closes after refreshing the list', async () => {
    const { wrapper, store, connection, mocks } = mountModal()
    const vm = wrapper.vm as any
    vm.open()
    vm.databases.find(({ name }) => name === 'app').checked = true
    connection.listDatabases.mockResolvedValue(['current'])

    await vm.drop()

    expect(mocks.$confirm).toHaveBeenCalledTimes(1)
    expect(connection.dropDatabases).toHaveBeenCalledWith(['app'])
    expect(store.state.databaseList).toEqual(['current'])
    expect(vm.databases.map(({ name }) => name)).toEqual(['current'])
    expect(mocks.$modal.hide).toHaveBeenCalledWith('drop-databases')
    wrapper.destroy()
  })

  it('keeps failed databases selected for retry after partial success', async () => {
    const { wrapper, store, connection, mocks } = mountModal({
      state: { databaseList: ['current', 'first', 'second'] }
    })
    const vm = wrapper.vm as any
    vm.open()
    vm.databases.forEach(database => { database.checked = true })
    connection.dropDatabases.mockResolvedValue([
      { name: 'first' }, { name: 'second', error: 'permission denied' }
    ])
    connection.listDatabases.mockResolvedValue(['current', 'second'])

    await vm.drop()

    expect(connection.dropDatabases).toHaveBeenCalledWith(['first', 'second'])
    expect(vm.databases.map(({ name, checked }) => ({ name, checked }))).toEqual([
      { name: 'current', checked: false }, { name: 'second', checked: true }
    ])
    expect(vm.error).toContain('second: permission denied')
    expect(mocks.$noty.success).toHaveBeenCalledWith('Dropped 1 database: first')
    expect(mocks.$noty.error).toHaveBeenCalled()
    expect(store.state.databaseList).toEqual(['current', 'second'])
    expect(mocks.$modal.hide).not.toHaveBeenCalled()

    connection.dropDatabases.mockResolvedValue([{ name: 'second' }])
    connection.listDatabases.mockResolvedValue(['current'])
    await vm.drop()
    expect(connection.dropDatabases).toHaveBeenLastCalledWith(['second'])
    expect(store.state.databaseList).toEqual(['current'])
    expect(vm.databases.map(({ name }) => name)).toEqual(['current'])
    expect(mocks.$modal.hide).toHaveBeenCalledWith('drop-databases')
    wrapper.destroy()
  })

  it('does not refresh or overwrite state if the connection changes during deletion', async () => {
    const { wrapper, store, connection } = mountModal({
      state: { databaseList: ['current', 'first', 'second'] }
    })
    const vm = wrapper.vm as any
    vm.open()
    vm.databases.forEach(database => { database.checked = true })
    const anotherConnection = {
      dropDatabases: vi.fn(), listDatabases: vi.fn().mockResolvedValue(['other'])
    }
    connection.dropDatabases.mockImplementationOnce(async (selected: string[]) => {
      store.state.connection = anotherConnection
      store.state.usedConfig = { id: 'connection-2' }
      return selected.map(name => ({ name }))
    })

    await vm.drop()

    expect(connection.dropDatabases).toHaveBeenCalledWith(['first', 'second'])
    expect(anotherConnection.dropDatabases).not.toHaveBeenCalled()
    expect(connection.listDatabases).not.toHaveBeenCalled()
    expect(anotherConnection.listDatabases).not.toHaveBeenCalled()
    expect(store.state.databaseList).toEqual(['current', 'first', 'second'])
    expect(store.state.connection).toBe(anotherConnection)
    expect(vm.databases).toEqual([])
    expect(vm.error).toBeNull()
    wrapper.destroy()
  })

  it('does not start the bulk drop if the connection changes during confirmation', async () => {
    let resolveConfirmation!: (confirmed: boolean) => void
    const { wrapper, store, connection, mocks } = mountModal({
      state: { databaseList: ['current', 'app'] },
      mocks: { $confirm: vi.fn(() => new Promise(resolve => { resolveConfirmation = resolve })) }
    })
    const vm = wrapper.vm as any
    vm.open()
    vm.databases.find(({ name }) => name === 'app').checked = true
    const dropPromise = vm.drop()
    await Promise.resolve()
    store.state.connection = { dropDatabases: vi.fn(), listDatabases: vi.fn() }
    resolveConfirmation(true)

    await dropPromise

    expect(mocks.$confirm).toHaveBeenCalledTimes(1)
    expect(connection.dropDatabases).not.toHaveBeenCalled()
    expect(connection.listDatabases).not.toHaveBeenCalled()
    expect(store.state.databaseList).toEqual(['current', 'app'])
    wrapper.destroy()
  })

  it('does not confirm deletion when the connection type does not support it', async () => {
    const { wrapper, connection, mocks } = mountModal({ state: { connectionType: 'redis' } })
    const vm = wrapper.vm as any
    vm.open()
    vm.databases.find(({ name }) => name === 'app').checked = true
    await vm.drop()
    expect(mocks.$confirm).not.toHaveBeenCalled()
    expect(connection.dropDatabases).not.toHaveBeenCalled()
    expect(vm.error).toContain('not supported')
    wrapper.destroy()
  })

  it('reports refresh errors and keeps failed rows retryable', async () => {
    const { wrapper, connection, mocks } = mountModal({ state: { databaseList: ['current', 'app'] } })
    const vm = wrapper.vm as any
    vm.open()
    vm.databases.find(({ name }) => name === 'app').checked = true
    connection.dropDatabases.mockResolvedValue([{ name: 'app', error: 'denied' }])
    connection.listDatabases.mockRejectedValue(new Error('offline'))
    await vm.drop()
    expect(vm.databases).toEqual([
      { name: 'current', id: 'drop-db-0', checked: false },
      { name: 'app', id: 'drop-db-1', checked: true }
    ])
    expect(vm.error).toContain('Database list refresh failed: offline')
    expect(mocks.$noty.warning).toHaveBeenCalled()
    wrapper.destroy()
  })

  it('prevents duplicate deletion requests while a deletion is in progress', async () => {
    const { wrapper, connection, mocks } = mountModal()
    const vm = wrapper.vm as any
    vm.open()
    vm.databases.find(({ name }) => name === 'app').checked = true
    let resolveDrop!: (results: { name: string }[]) => void
    connection.dropDatabases.mockImplementationOnce(() => new Promise(resolve => { resolveDrop = resolve }))
    const firstDrop = vm.drop()
    await Promise.resolve()
    await vm.drop()
    expect(mocks.$confirm).toHaveBeenCalledTimes(1)
    expect(connection.dropDatabases).toHaveBeenCalledTimes(1)
    resolveDrop([{ name: 'app' }])
    await firstDrop
    wrapper.destroy()
  })
})
