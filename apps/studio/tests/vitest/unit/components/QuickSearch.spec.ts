import { describe, expect, it, vi, beforeEach } from 'vitest'
import { shallowMount, createLocalVue } from '@vue/test-utils'
import Vue from 'vue'
import Vuex from 'vuex'
import QuickSearch from '@/components/quicksearch/QuickSearch.vue'
import { AppEvent } from '@/common/AppEvent'
import { columnIndexItems, prepareIndex } from '@/store/modules/SearchModule'

const localVue = createLocalVue()
localVue.use(Vuex)
localVue.directive('hotkey', {})

const column = (tableName: string, columnName: string, schemaName = 'public', dataType = 'text') =>
  ({ schemaName, tableName, columnName, dataType })

function mountQuickSearch({ tables = [], rows = [], status = 'ready', database = 'db', connectionType = 'postgresql' }: any = {}) {
  const ensureLoaded = vi.fn()
  const entities = tables.map((t) => {
    const title = t.schema ? `${t.schema}.${t.name}` : t.name
    return { item: t, type: 'table', title, id: title }
  })
  const store = new Vuex.Store<any>({
    state: { usedConfig: { workspaceId: 1, id: 1 }, tables, database, connectionType },
    getters: { isUltimate: () => false },
    modules: {
      search: { namespaced: true, state: { searching: false }, getters: { database: () => entities }, actions: { search() {} } },
      tabs: { namespaced: true, state: { tabs: [] } },
      plugins: { namespaced: true, modules: { snapshots: { namespaced: true, getters: { snapshotsById: () => ({}) } } } },
      columnIndex: {
        namespaced: true,
        state: { status, index: status === 'ready' ? Object.freeze(prepareIndex(columnIndexItems(rows))) : null },
        actions: { ensureLoaded },
      },
    },
  })
  const noty = { error: vi.fn() }
  const wrapper = shallowMount(QuickSearch as any, {
    localVue,
    store,
    stubs: { 'x-progressbar': true },
    mocks: { $noty: noty, $config: { isMac: false }, $vHotkeyKeymap: () => ({}) },
  })
  return { wrapper, ensureLoaded, noty, store }
}

async function search(wrapper, term: string) {
  await wrapper.setData({ searchTerm: term })
  await Vue.nextTick()
}

beforeEach(() => {
  Vue.prototype.$util = { send: vi.fn().mockResolvedValue([]) }
})

describe('Quick Search column results', () => {
  it('dispatches columnIndex/ensureLoaded on mount', () => {
    const { ensureLoaded } = mountQuickSearch()

    expect(ensureLoaded).toHaveBeenCalledTimes(1)
  })

  it('shows entity results before a Columns group', async () => {
    const tables = Array.from({ length: 25 }, (_, n) => ({ name: `id_table_${n}`, schema: 'public', entityType: 'table' }))
    const rows = Array.from({ length: 30 }, (_, n) => column('users', `id_${n}`))
    const { wrapper } = mountQuickSearch({ tables, rows })

    await search(wrapper, 'id')

    const items = wrapper.findAll('.results li').wrappers
    const headerAt = items.findIndex((li) => li.classes('group-header'))
    expect(headerAt).toBe(20)
    expect(items[headerAt].text()).toBe('Columns')
    expect(items.length).toBe(41)
  })

  it('renders parent and type for a column', async () => {
    const { wrapper } = mountQuickSearch({ rows: [column('users', 'email')] })

    await search(wrapper, 'email')

    expect(wrapper.find('.result-item .column-parent').text()).toBe('public.users · text')
  })

  it('Enter on a column opens its table', async () => {
    const table = { name: 'users', schema: 'public', entityType: 'table' }
    const { wrapper } = mountQuickSearch({ tables: [table], rows: [column('users', 'email')] })
    const emit = vi.spyOn(wrapper.vm.$root, '$emit')

    await search(wrapper, 'email')
    ;(wrapper.vm as any).enter()

    expect(emit).toHaveBeenCalledWith(AppEvent.loadTable, { table })
  })

  it('Ctrl+Enter on a column opens its table properties', async () => {
    const table = { name: 'users', schema: 'public', entityType: 'table' }
    const { wrapper } = mountQuickSearch({ tables: [table], rows: [column('users', 'email')] })
    const emit = vi.spyOn(wrapper.vm.$root, '$emit')

    await search(wrapper, 'email')
    ;(wrapper.vm as any).metaEnter()

    expect(emit).toHaveBeenCalledWith(AppEvent.openTableProperties, { table })
  })

  it('finds MySQL tables without a schema', async () => {
    const table = { name: 'orders', entityType: 'table' }
    const { wrapper } = mountQuickSearch({ tables: [table], rows: [column('orders', 'total', 'shop')], database: 'shop' })
    const emit = vi.spyOn(wrapper.vm.$root, '$emit')

    await search(wrapper, 'total')
    ;(wrapper.vm as any).enter()

    expect(emit).toHaveBeenCalledWith(AppEvent.loadTable, { table })
  })

  it('shows an error when the column table is missing', async () => {
    const { wrapper, noty } = mountQuickSearch({ rows: [column('ghost', 'email')] })

    await search(wrapper, 'email')
    ;(wrapper.vm as any).enter()

    expect(noty.error).toHaveBeenCalledWith('Table not found: public.ghost')
    expect(wrapper.emitted('close')).toBeUndefined()
  })

  it('shows the indexing hint while loading and keeps entity results', async () => {
    const { wrapper } = mountQuickSearch({ tables: [{ name: 'users', schema: 'public', entityType: 'table' }], status: 'loading' })

    await search(wrapper, 'users')

    expect(wrapper.find('.column-index-status').text()).toBe('Indexing columns…')
    expect(wrapper.findAll('.result-item').length).toBe(1)
  })

  it('keeps the selected result scrolled into view', async () => {
    const scrollIntoView = vi.fn()
    Element.prototype.scrollIntoView = scrollIntoView
    const rows = Array.from({ length: 30 }, (_, n) => column('users', `id_${n}`))
    const { wrapper } = mountQuickSearch({ rows })

    await search(wrapper, 'id')
    await wrapper.setData({ selectedItem: 15 })
    await Vue.nextTick()

    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' })
    expect(scrollIntoView.mock.contexts.at(-1).classList.contains('selected')).toBe(true)
  })

  it.each([
    ['postgresql', 'Type a table, column or query name'],
    ['sqlite', 'Type a table or query name'],
  ])('describes what %s can search for', (connectionType, text) => {
    const { wrapper } = mountQuickSearch({ connectionType })

    expect(wrapper.find('.results.empty p').text()).toBe(text)
  })

  it('shows a hint when column search fails', async () => {
    const { wrapper } = mountQuickSearch({ status: 'error' })

    expect(wrapper.find('.column-index-status').text()).toBe('Column search unavailable')
  })
})
