import { describe, it, expect, beforeEach } from 'vitest'
import Vue from 'vue'
import Vuex from 'vuex'
import { TabModule } from '@/store/modules/TabModule'
import { TransportOpenTab, getFilters, getRawFilter } from '@/common/transport/TransportOpenTab'

Vue.use(Vuex)

function buildStore() {
  return new Vuex.Store<any>({
    state: {
      workspaceId: -1,
      usedConfig: { id: null },
      'data/queries': { items: [{ id: 7, text: 'select * from saved' }] },
    },
    modules: { tabs: TabModule },
  })
}

let store: ReturnType<typeof buildStore>

beforeEach(() => {
  Vue.prototype.$util = { send: async (_channel: string, args: any) => args?.obj }
  store = buildStore()
})

const users = { name: 'users', schema: 'public', entityType: 'table' }

describe('tabs/findOrAddTableTab', () => {
  it('adds a table tab with a raw filter', async () => {
    const tab: TransportOpenTab = await store.dispatch('tabs/findOrAddTableTab', {
      ...users, tabType: 'table', filters: "name like 'A%'",
    })
    expect(store.state.tabs.tabs).toEqual([tab])
    expect(tab).toMatchObject({ tabType: 'table', tableName: 'users', schemaName: 'public' })
    expect(getRawFilter(tab)).toBe("name like 'A%'")
    expect(getFilters(tab)).toBeNull()
  })

  it('reuses the open tab and replaces its filter only when given one', async () => {
    const filters = [{ field: 'id', type: '>', value: '1', op: 'AND' }]
    const first = await store.dispatch('tabs/findOrAddTableTab', { ...users, tabType: 'table', filters })
    const again = await store.dispatch('tabs/findOrAddTableTab', { ...users, tabType: 'table' })
    expect(again).toBe(first)
    expect(getFilters(again)).toEqual(filters)

    await store.dispatch('tabs/findOrAddTableTab', { ...users, tabType: 'table', filters: 'id = 2' })
    expect(store.state.tabs.tabs).toHaveLength(1)
    expect(getRawFilter(first)).toBe('id = 2')
  })

  it('keeps table and structure tabs apart', async () => {
    const data = await store.dispatch('tabs/findOrAddTableTab', { ...users, tabType: 'table' })
    const structure = await store.dispatch('tabs/findOrAddTableTab', { ...users, tabType: 'table-properties' })
    expect(structure).not.toBe(data)
    expect(structure.tabType).toBe('table-properties')
    expect(structure.filters).toBeUndefined()
  })
})

describe('tabs/cliTabs', () => {
  it('describes each tab, with the sql of query tabs and the filter of table tabs', async () => {
    const table = await store.dispatch('tabs/findOrAddTableTab', { ...users, tabType: 'table', filters: 'id = 1' })
    const saved = await store.dispatch('tabs/add', { item: { tabType: 'query', title: 'Saved', queryId: 7, unsavedChanges: false }, endOfPosition: true })
    const draft = await store.dispatch('tabs/add', { item: { tabType: 'query', title: 'Draft', unsavedChanges: true }, endOfPosition: true })
    await store.dispatch('tabs/setActive', draft)
    await store.dispatch('tabs/setQueryText', { tabId: draft.id, sql: 'select 1' })

    expect(store.getters['tabs/cliTabs']).toEqual([
      { id: table.id, type: 'table', title: 'users', active: false, unsaved: false, name: 'users', schema: 'public', filters: 'id = 1' },
      { id: saved.id, type: 'query', title: 'Saved', active: false, unsaved: false, savedQueryId: 7, sql: 'select * from saved' },
      { id: draft.id, type: 'query', title: 'Draft', active: true, unsaved: true, sql: 'select 1' },
    ])
  })

  it('throws for a tab that is not open', () => {
    expect(() => store.getters['tabs/findTab'](99)).toThrow('No open tab with id 99.')
  })
})
