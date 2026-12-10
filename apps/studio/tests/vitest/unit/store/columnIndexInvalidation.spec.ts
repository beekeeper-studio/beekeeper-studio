import { describe, it, expect, beforeEach } from 'vitest'
import store from '@/store'
import { prepareIndex } from '@/store/modules/SearchModule'

const id = { columnName: 'id', dataType: 'integer' }
const name = { columnName: 'usr_nm', dataType: 'text' }

function markIndexReady() {
  store.commit('columnIndex/loading', { connection: store.state.connection, database: store.state.database })
  store.commit('columnIndex/ready', prepareIndex([]))
}

describe('column index invalidation on column changes', () => {
  beforeEach(() => {
    store.commit('tables', [])
    markIndexReady()
  })

  it('invalidates when a loaded table changes its columns (Structure tab edits)', async () => {
    const table: any = { name: 'users', schema: 'public', entityType: 'table', columns: [id, name] }
    store.commit('tables', [table])
    Object.assign(store.state.connection, { listTableColumns: async () => [id, { ...name, columnName: 'user_name' }] })

    await store.dispatch('updateTableColumns', table)

    expect(store.state.columnIndex.status).toBe('idle')
  })

  it('keeps the index when a table loads its columns for the first time', async () => {
    const table: any = { name: 'users', schema: 'public', entityType: 'table' }
    store.commit('tables', [table])
    Object.assign(store.state.connection, { listTableColumns: async () => [id, name] })

    await store.dispatch('updateTableColumns', table)

    expect(store.state.columnIndex.status).toBe('ready')
  })

  it('keeps the index when the columns did not change', async () => {
    const table: any = { name: 'users', schema: 'public', entityType: 'table', columns: [id, name] }
    store.commit('tables', [table])
    Object.assign(store.state.connection, { listTableColumns: async () => [id, name] })

    await store.dispatch('updateTableColumns', table)

    expect(store.state.columnIndex.status).toBe('ready')
  })
})
