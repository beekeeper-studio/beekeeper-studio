import { describe, it, expect, beforeEach, afterEach } from "vitest";
import Vue from 'vue'
import Vuex from 'vuex'
import { TestOrmConnection } from '@tests/lib/TestOrmConnection'
import { SavedConnection } from '@/common/appdb/models/saved_connection'
import { UsedConnection } from '@/common/appdb/models/used_connection'
import { AppDbHandlers } from '@/handlers/appDbHandlers'
import { UtilUsedConnectionModule } from '@/store/modules/data/used_connection/UtilityUsedConnectionModule'
import { createConfig } from '@tests/vitest/integration/utils/config'

Vue.use(Vuex)

const WORKSPACE_ID = -1

function buildSavedConnection(overrides: Partial<SavedConnection> = {}): SavedConnection {
  const c = new SavedConnection()
  c.connectionType = 'postgresql'
  c.name = 'My Saved Conn'
  c.host = 'old-host.example.com'
  c.port = 5432
  c.username = 'olduser'
  c.defaultDatabase = 'mydb'
  Object.assign(c, overrides)
  return c
}

// Build a plain object that mirrors what the renderer receives for a saved
// connection. We can't just spread `saved` because several fields (e.g.
// `connectionType`, `port`, `socketPath`) are implemented as getter/setters
// backed by underscored fields - a raw spread would only copy the underscored
// versions. Round-tripping through the find handler matches production, where
// the renderer gets a plain object via `transformConn`.
async function asConfig(saved: SavedConnection, workspaceId: number) {
  const fetched = await AppDbHandlers['appdb/saved/findOneBy']({
    options: { id: saved.id }
  })
  return { ...fetched, workspaceId }
}

function buildStore() {
  return new Vuex.Store({
    state: { workspaceId: WORKSPACE_ID },
    modules: {
      'data/usedconnections': UtilUsedConnectionModule,
      // load() asks this module to load the saved connections behind the recents
      'data/connections': {
        namespaced: true,
        actions: { loadLinkedSavedConnections() {} },
      },
    }
  })
}

describe('UsedConnection.recordUse', () => {
  let store: ReturnType<typeof buildStore>

  beforeEach(async () => {
    await TestOrmConnection.connect()

    // Wire the Vuex action's $util.send to call the real AppDbHandlers
    Vue.prototype.$util = {
      send: async (channel: string, args: any) => {
        const handler = (AppDbHandlers as any)[channel]
        if (!handler) throw new Error(`No handler for ${channel}`)
        return await handler(args)
      }
    }

    ;(window as any).bksConfig = createConfig()
    store = buildStore()
  })

  afterEach(async () => {
    await TestOrmConnection.disconnect()
  })

  it('creates a new used_connection on first use', async () => {
    const saved = buildSavedConnection()
    await saved.save()

    await UsedConnection.recordUse(await asConfig(saved, WORKSPACE_ID))

    const all = await UsedConnection.find()
    expect(all).toHaveLength(1)
    expect(all[0].connectionId).toBe(saved.id)
    expect(all[0].host).toBe('old-host.example.com')
  })

  it('updates the used_connection details when the saved_connection has been edited', async () => {
    // First, save and "use" a saved connection
    const saved = buildSavedConnection()
    await saved.save()

    await UsedConnection.recordUse(await asConfig(saved, WORKSPACE_ID))

    // Reload the store's items so the second recordUse call sees the
    // existing used_connection (mirrors what `data/usedconnections/load`
    // does on app startup).
    await store.dispatch('data/usedconnections/load')

    // Now imagine the user edits the saved connection's host/port/etc.
    saved.host = 'new-host.example.com'
    saved.port = 6543
    saved.username = 'newuser'
    await saved.save()

    // Connect again with the updated config
    await UsedConnection.recordUse(await asConfig(saved, WORKSPACE_ID))

    // There should still be exactly one used_connection, and it should
    // reflect the *new* connection details.
    const all = await UsedConnection.find()
    expect(all).toHaveLength(1)
    expect(all[0].connectionId).toBe(saved.id)
    expect(all[0].host).toBe('new-host.example.com')
    expect(all[0].port).toBe(6543)
    expect(all[0].username).toBe('newuser')
  })

  it('shows only the configured number of recent connections, without deleting any', async () => {
    // A connection with nothing saved behind it gets a fresh row on every
    // connect, so the rows pile up. The list shows the newest
    // ui.connectionSidebar.recentConnectionsLimit; the rest stay in the table.
    const limit = (window as any).bksConfig.ui.connectionSidebar.recentConnectionsLimit
    expect(limit).toBe(10)

    for (let i = 0; i < 13; i++) {
      const fresh = await AppDbHandlers['appdb/saved/new']({
        init: { connectionType: 'postgresql', host: `quick-${i}.example.com` }
      })
      await UsedConnection.recordUse({ ...fresh, id: null, workspaceId: WORKSPACE_ID })
    }

    expect(await UsedConnection.count()).toBe(13)

    await store.dispatch('data/usedconnections/load')
    const listed = store.getters['data/usedconnections/orderedUsedConfigs']
    expect(listed).toHaveLength(limit)

    // Newest first, oldest three left off the end.
    const hosts = listed.map((c: any) => c.host)
    expect(hosts[0]).toBe('quick-12.example.com')
    expect(hosts).toContain('quick-3.example.com')
    expect(hosts).not.toContain('quick-2.example.com')
    expect(hosts).not.toContain('quick-0.example.com')
  })
})
