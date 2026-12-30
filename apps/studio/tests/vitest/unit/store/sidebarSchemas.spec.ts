import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import store from '@/store'
import VirtualTableList from '@/components/sidebar/core/table_list/VirtualTableList.vue'

const table = (schema: string, name: string) => ({ schema, name })
const routine = (schema: string, name: string) => ({ schema, name, id: name, type: 'function' })

const listSchemas = vi.fn()

function stubConnection(tables: any[], routines: any[] = []) {
  Object.assign(store.state.connection, {
    listTables: async () => tables,
    listViews: async () => [],
    listMaterializedViews: async () => [],
    listRoutines: async () => routines,
    listSchemas,
  })
}

async function load(connectionType = 'postgresql') {
  store.commit('newConnection', { connectionType })
  await store.dispatch('updateTables')
  await store.dispatch('updateRoutines')
}

const names = () => store.getters.sidebarSchemas.map((s) => s.schema)

describe('sidebarSchemas', () => {
  beforeEach(() => {
    store.commit('clearConnection')
    listSchemas.mockReset().mockResolvedValue([
      'app', 'empty_one', 'information_schema', 'pg_catalog', 'pg_temp_3', 'pg_toast', 'public'
    ])
    stubConnection([
      table('app', 'users'),
      table('information_schema', 'columns'),
      table('pg_catalog', 'pg_class'),
    ])
  })

  afterEach(() => {
    store.commit('clearConnection')
    store.commit('newConnection', null)
  })

  it('includes empty schemas, public first, without empty system schemas', async () => {
    await load()

    expect(names()).toEqual(['public', 'app', 'empty_one', 'information_schema', 'pg_catalog'])
    const empty = store.getters.sidebarSchemas.find((s) => s.schema === 'empty_one')
    expect(empty).toEqual({ schema: 'empty_one', tables: [], routines: [] })
  })

  it('gives an empty schema its own folder in the table list', async () => {
    await load()
    const { computed, methods } = (VirtualTableList as any).options
    const ctx: any = {
      sidebarSchemas: computed.sidebarSchemas.call({ $store: store }),
      defaultSchema: 'public',
      pins: [],
      hiddenSchemas: [],
      hiddenEntities: [],
    }
    methods.generateItems.call(ctx)

    expect(ctx.items.filter((i) => i.type === 'schema').map((i) => i.entity)).toEqual(names())
    expect(ctx.items.filter((i) => i.parent.entity === 'empty_one')).toEqual([])
  })

  it('handles a schema named like an object property', async () => {
    listSchemas.mockResolvedValue(['constructor'])
    await load()

    expect(store.getters.sidebarSchemas.find((s) => s.schema === 'constructor'))
      .toEqual({ schema: 'constructor', tables: [], routines: [] })
  })

  it('lists a schema that only has routines once', async () => {
    stubConnection([table('app', 'users'), table('pg_catalog', 'pg_class')], [routine('empty_one', 'fn')])
    await load()

    const matches = store.getters.sidebarSchemas.filter((s) => s.schema === 'empty_one')
    expect(matches).toHaveLength(1)
    expect(matches[0].routines).toHaveLength(1)
  })

  it('shows the empty schemas of a database without any tables', async () => {
    stubConnection([])
    listSchemas.mockResolvedValue(['one', 'public'])
    await load()

    expect(names()).toEqual(['public', 'one'])
  })

  it('leaves empty schemas out while filtering by name', async () => {
    await load()
    store.commit('filterQuery', 'users')

    expect(names()).toEqual(['app'])
  })

  it.each(['showTables', 'showViews', 'showRoutines'])('leaves empty schemas out while %s is off', async (toggle) => {
    await load()
    store.commit(toggle)

    expect(names()).toEqual(store.getters.schemaTables.map((s) => s.schema))
    expect(names()).not.toContain('empty_one')
  })

  it('keeps a schema that only holds partitions, which the list hides', async () => {
    stubConnection([
      { ...table('app', 'events'), tabletype: 'p' },
      { ...table('empty_one', 'events_2026'), tabletype: 'r', parenttype: 'p' },
    ])
    await load()

    expect(store.getters.sidebarSchemas.find((s) => s.schema === 'empty_one').tables).toEqual([])
  })

  it('keeps routines under their own schema when there are no tables', async () => {
    stubConnection([], [routine('public', 'fn')])
    listSchemas.mockResolvedValue(['one', 'public'])
    await load()

    expect(store.getters.sidebarSchemas.map((s) => [s.schema, s.routines.map((r) => r.name)]))
      .toEqual([['public', ['fn']], ['one', []]])
  })

  it('follows created and dropped schemas on refresh', async () => {
    await load()
    listSchemas.mockResolvedValue(['app', 'brand_new', 'public'])
    await store.dispatch('updateTables')

    expect(names()).toEqual(['public', 'app', 'brand_new', 'information_schema', 'pg_catalog'])
  })

  it('forgets the schemas when the tables are unloaded', async () => {
    await load()
    store.commit('unloadTables')

    expect(names()).toEqual([null])
  })

  it('keeps empty schemas out of schemaTables, which the import screens list', async () => {
    await load()

    expect(store.getters.schemaTables.map((s) => s.schema)).toEqual(['app', 'information_schema', 'pg_catalog'])
  })

  it('still loads the tables when the schemas cannot be listed', async () => {
    listSchemas.mockRejectedValue(new Error('permission denied'))
    await load()

    expect(names()).toEqual(['app', 'information_schema', 'pg_catalog'])
  })

  it.each(['mysql', 'sqlserver', 'surrealdb'])('does not list schemas for %s', async (connectionType) => {
    await load(connectionType)

    expect(listSchemas).not.toHaveBeenCalled()
    expect(names()).toEqual(['app', 'information_schema', 'pg_catalog'])
  })
})
