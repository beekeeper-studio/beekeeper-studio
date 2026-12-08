import { describe, it, expect, beforeEach, afterEach } from "vitest";
import Vue from 'vue'
import Vuex, { Store } from 'vuex'
import { TestOrmConnection } from '@tests/lib/TestOrmConnection'
import { AppDbHandlers } from '@/handlers/appDbHandlers'
import { ConnectionFolder } from '@/common/appdb/models/ConnectionFolder'
import { QueryFolder } from '@/common/appdb/models/QueryFolder'
import { UtilConnectionFolderModule } from '@/store/modules/data/connection_folder/UtilityConnectionFolderModule'
import { UtilQueryFolderModule } from '@/store/modules/data/query_folder/UtilityQueryFolderModule'

Vue.use(Vuex)

// Collapsing a folder drops its child folders from the store, and expanding it
// again has to fetch them back. These run against the real appdb handlers
// because the bug was in the WHERE clause they build: an empty `ids` param
// became `id IS NULL`, ANDed onto `parentId IN (...)`, so nothing matched.
describe.each([
  { label: 'connection folders', Model: ConnectionFolder, module: UtilConnectionFolderModule, path: 'data/connectionFolders', entity: 'connectionFolder' },
  { label: 'query folders', Model: QueryFolder, module: UtilQueryFolderModule, path: 'data/queryFolders', entity: 'queryFolder' },
])('reloading nested $label', ({ Model, module, path, entity }) => {
  let store: Store<any>

  async function saveFolder(name: string, parentId: number | null = null) {
    const folder = new Model()
    folder.name = name
    folder.parentId = parentId
    return await folder.save()
  }

  // Puts every folder in the store, as if they were all expanded. This goes
  // around refresh(), which only loads nested folders because its
  // `{ default: true }` query happens to match every folder.
  async function loadAllFolders() {
    const folders = await (AppDbHandlers as any)[`appdb/${entity}/find`]({ options: {} })
    await store.dispatch(`${path}/mutate`, { type: 'set', data: folders })
  }

  function folderNames(): string[] {
    return store.state[path].items.map((f: any) => f.name).sort()
  }

  beforeEach(async () => {
    await TestOrmConnection.connect()

    Vue.prototype.$util = {
      send: async (channel: string, args: any) => {
        const handler = (AppDbHandlers as any)[channel]
        if (!handler) throw new Error(`No handler for ${channel}`)
        return await handler(args)
      }
    }

    store = new Vuex.Store<any>({
      state: { workspaceId: -1 },
      modules: { [path]: module },
    })
  })

  afterEach(async () => {
    await TestOrmConnection.disconnect()
  })

  it('loads the child folders back when their parent is expanded again', async () => {
    const test = await saveFolder('TEST')
    await saveFolder('Azure', test.id)
    await saveFolder('IAM', test.id)

    await loadAllFolders()
    expect(folderNames()).toEqual(['Azure', 'IAM', 'TEST'])

    // collapse
    await store.dispatch(`${path}/unloadByParentIds`, [test.id])
    expect(folderNames()).toEqual(['TEST'])

    // expand
    const { error } = await store.dispatch(`${path}/loadByParentIds`, [test.id])
    expect(error).toBeNull()
    expect(folderNames()).toEqual(['Azure', 'IAM', 'TEST'])
  })

  it('only loads the children of the expanded folder', async () => {
    const test = await saveFolder('TEST')
    const dev = await saveFolder('DEV')
    await saveFolder('Azure', test.id)
    await saveFolder('Local', dev.id)

    await loadAllFolders()
    await store.dispatch(`${path}/unloadByParentIds`, [test.id, dev.id])
    expect(folderNames()).toEqual(['DEV', 'TEST'])

    await store.dispatch(`${path}/loadByParentIds`, [test.id])
    expect(folderNames()).toEqual(['Azure', 'DEV', 'TEST'])
  })

  it('shows a reloaded child folder under its parent in the tree', async () => {
    const test = await saveFolder('TEST')
    await saveFolder('Azure', test.id)

    await loadAllFolders()
    await store.dispatch(`${path}/unloadByParentIds`, [test.id])
    await store.dispatch(`${path}/loadByParentIds`, [test.id])

    const parentNode = store.state[path].nodes.map.get(`folder-${test.id}`)
    expect(parentNode.children.map((n: any) => n.name)).toEqual(['Azure'])
  })
})
