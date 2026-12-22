import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import Vue from 'vue'
import Vuex, { Store } from 'vuex'
import _ from 'lodash'
import { TestOrmConnection } from '@tests/lib/TestOrmConnection'
import { AppDbHandlers } from '@/handlers/appDbHandlers'
import { SavedConnection } from '@/common/appdb/models/saved_connection'
import { ConnectionFolder } from '@/common/appdb/models/ConnectionFolder'
import { UsedConnection } from '@/common/appdb/models/used_connection'
import { UtilConnectionModule } from '@/store/modules/data/connection/UtilityConnectionModule'
import { CloudConnectionModule } from '@/store/modules/data/connection/CloudConnectionModule'
import { UtilUsedConnectionModule } from '@/store/modules/data/used_connection/UtilityUsedConnectionModule'
import { ICloudSavedConnection } from '@/common/interfaces/IConnection'
import { createConfig } from '@tests/vitest/integration/utils/config'

Vue.use(Vuex)

const WORKSPACE_ID = -1

// The recent list draws a row's name and colour from the saved connection
// behind it, which has to be in `data/connections`. Those only load when their
// folder is expanded, so loading the recent list has to load them too.
describe('recent connections in a local workspace', () => {
  let store: Store<any>
  let folder: ConnectionFolder
  let send: ReturnType<typeof vi.fn>

  async function saveConnection(name: string, connectionFolderId: number | null = folder.id) {
    const c = new SavedConnection()
    c.connectionType = 'postgresql'
    c.name = name
    c.host = `${name}.example.com`
    c.port = 5432
    c.connectionFolderId = connectionFolderId
    return await c.save()
  }

  // Mirrors conn/create recording the use, then the renderer reloading the
  // recent list (store/index.ts, after connecting).
  async function connectTo(saved: SavedConnection) {
    const config = await AppDbHandlers['appdb/saved/findOneBy']({ options: { id: saved.id } })
    await UsedConnection.recordUse({ ...config, workspaceId: WORKSPACE_ID })
    await store.dispatch('data/usedconnections/load')
  }

  function loadedNames(): string[] {
    return store.state['data/connections'].items.map((c: any) => c.name).sort()
  }

  beforeEach(async () => {
    await TestOrmConnection.connect()

    // A spy so tests can see the queries sent, but every call still goes
    // through the real handler.
    send = vi.fn(async (channel: string, args: any) => {
      const handler = (AppDbHandlers as any)[channel]
      if (!handler) throw new Error(`No handler for ${channel}`)
      return await handler(args)
    })
    Vue.prototype.$util = { send }

    ;(window as any).bksConfig = createConfig()

    store = new Vuex.Store<any>({
      state: { workspaceId: WORKSPACE_ID },
      modules: {
        'data/connections': UtilConnectionModule,
        'data/usedconnections': UtilUsedConnectionModule,
      }
    })

    folder = new ConnectionFolder()
    folder.name = 'TEST'
    folder = await folder.save()

    // The folder starts out collapsed, so only root connections are loaded.
    await store.dispatch('data/connections/refresh', [])
  })

  afterEach(async () => {
    await TestOrmConnection.disconnect()
  })

  it('loads the saved connection behind a recent in a collapsed folder', async () => {
    const mongo = await saveConnection('Mongo')
    await store.dispatch('data/connections/refresh', [])
    expect(loadedNames()).toEqual([])

    await connectTo(mongo)

    expect(loadedNames()).toEqual(['Mongo'])
  })

  it('keeps a connection used later in the session when its folder is collapsed', async () => {
    const mongo = await saveConnection('Mongo')
    await connectTo(mongo)

    // Expanding the folder fills in the linked ids, and the old code never
    // worked them out again after that.
    await store.dispatch('data/connections/loadByParentIds', [folder.id])
    expect(store.state['data/connections'].linkedSavedConnectionIds).toEqual([mongo.id])

    const azure = await saveConnection('Azure Postgres')
    await connectTo(azure)

    // Collapsing keeps only the linked ids, so with a stale list Azure
    // Postgres would be dropped here and shown as temporary.
    await store.dispatch('data/connections/unloadByParentIds', [folder.id])
    expect(loadedNames()).toEqual(['Azure Postgres', 'Mongo'])
  })

  it('keeps a recent connection loaded when its folder is collapsed', async () => {
    const mongo = await saveConnection('Mongo')
    await saveConnection('Not Recent')
    await connectTo(mongo)

    await store.dispatch('data/connections/loadByParentIds', [folder.id])
    expect(loadedNames()).toEqual(['Mongo', 'Not Recent'])

    await store.dispatch('data/connections/unloadByParentIds', [folder.id])
    expect(loadedNames()).toEqual(['Mongo'])
  })

  it('leaves recents with no saved connection out of the query', async () => {
    const mongo = await saveConnection('Mongo')
    await connectTo(mongo)
    await store.dispatch('data/connections/mutate', { type: 'set', data: [] })

    // A connection that was never saved is recorded with a null connectionId
    const fresh = await AppDbHandlers['appdb/saved/new']({
      init: { connectionType: 'postgresql', host: 'quick.example.com' }
    })
    await UsedConnection.recordUse({ ...fresh, id: null, workspaceId: WORKSPACE_ID })

    send.mockClear()
    await store.dispatch('data/usedconnections/load')

    const linkedQueries = send.mock.calls
      .filter(([channel, args]) => channel === 'appdb/saved/find' && args.options.params?.ids)
      .map(([, args]) => args.options.params.ids)
    expect(linkedQueries).toEqual([[mongo.id]])
    expect(loadedNames()).toEqual(['Mongo'])
  })
})

describe('recent connections in a cloud workspace', () => {
  const CLOUD_WORKSPACE_ID = 1

  function cloudConnection(id: number, name: string, connectionFolderId: number | null): ICloudSavedConnection {
    return {
      id,
      name,
      connectionFolderId,
      workspaceId: CLOUD_WORKSPACE_ID,
      connectionType: 'postgresql',
      host: 'localhost',
      port: 5432,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as ICloudSavedConnection
  }

  function buildStore(list: ReturnType<typeof vi.fn>, initialItems: ICloudSavedConnection[], usedConnectionIds: number[]) {
    const module = _.cloneDeep(CloudConnectionModule)
    return new Vuex.Store<any>({
      state: { workspaceId: CLOUD_WORKSPACE_ID },
      getters: {
        cloudClient: () => ({ connections: { list } }),
      },
      modules: {
        'data/connections': {
          ...module,
          state: {
            ...(module.state as any),
            items: initialItems,
            linkedSavedConnectionIds: [],
          },
        },
        'data/usedconnections': {
          namespaced: true,
          getters: {
            orderedUsedConfigs: () => usedConnectionIds.map((connectionId) => ({ connectionId })),
          },
        },
      },
    })
  }

  it('loads the missing linked connection without dropping the ones already loaded', async () => {
    const expanded = [cloudConnection(1, 'Team DB', 10), cloudConnection(2, 'Staging', 10)]
    const recent = cloudConnection(3, 'Azure Postgres', 20)
    const list = vi.fn().mockResolvedValue([recent])

    const store = buildStore(list, expanded, [3])
    await store.dispatch('data/connections/loadLinkedSavedConnections')

    expect(list).toHaveBeenCalledTimes(1)
    expect(list.mock.calls[0][1].params).toEqual({ ids: [3] })
    // The cloud `load` replaces everything unless it's scoped with replaceIf.
    expect(store.state['data/connections'].items.map((c: any) => c.id).sort()).toEqual([1, 2, 3])
  })

  it('does not fetch when every linked connection is already loaded', async () => {
    const list = vi.fn().mockResolvedValue([])
    const store = buildStore(list, [cloudConnection(1, 'Team DB', 10)], [1])

    await store.dispatch('data/connections/loadLinkedSavedConnections')

    expect(list).not.toHaveBeenCalled()
  })
})
