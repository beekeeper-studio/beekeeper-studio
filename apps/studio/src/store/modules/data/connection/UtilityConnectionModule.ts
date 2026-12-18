import { IConnection } from "@/common/interfaces/IConnection";
import { DataState, DataStore, mutationsFor, utilActionsFor } from "@/store/modules/data/DataModuleBase";
import { accessGrantActions, accessGrantMutations } from "@/store/modules/data/access_grant/accessGrantStore";
import { FolderFetchModule, treeActions } from "@/store/modules/data/tree/treeStore";
import { ItemNodeModule } from "@/store/modules/data/tree/ItemNodeModule";
import _ from "lodash";
import Vue from "vue";

type State = DataState<IConnection> & {
  linkedSavedConnectionIds: number[]
}

export const UtilConnectionModule: DataStore<IConnection, State> = {
  namespaced: true,
  state() {
    return {
      items: [],
      loading: false,
      error: null,
      pollError: null,
      filter: undefined,
      pendingSaveIds: [],
      linkedSavedConnectionIds: []
    }
  },
  mutations: mutationsFor<IConnection>({
    connectionFilter(state: DataState<IConnection>, str: string) {
      state.filter = str;
    },
    linkedSavedConnectionIds(state: State, conns: number[]) {
      state.linkedSavedConnectionIds = conns;
    },
    ...accessGrantMutations(),
  }),
  modules: {
    nodes: ItemNodeModule('connectionFolderId', 'name'),
    folders: FolderFetchModule,
  },
  actions: {
    ...utilActionsFor<IConnection>('saved', {}),
    ...accessGrantActions('connections'),
    ...treeActions<IConnection>({ plural: 'connectionFolderIds', singular: 'connectionFolderId' }, true),
    async initialize() {
      // no-op
    },
    async afterMutate(context, { type, data }) {
      context.commit(`nodes/${type}`, data)
    },
    setConnectionFilter: _.debounce(function (context, filter) {
      context.commit('connectionFilter', filter);
      context.dispatch('search', filter);
    }, 500),

    // Reorder action for drag/drop - matches cloud module interface
    async reorder(context, { item, position, connectionFolderId }) {
      const existing = context.state.items.find(c => c.id === item.id)
      if (!existing) return

      const targetFolderId = connectionFolderId !== undefined ? connectionFolderId : existing.connectionFolderId

      // Get all siblings in the target folder, sorted by position
      const siblings = context.state.items
        .filter(c => c.connectionFolderId === targetFolderId)
        .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))

      // Build the new ordered list
      let newOrder: IConnection[]
      const itemWithoutSelf = siblings.filter(c => c.id !== item.id)

      if (typeof position === 'object') {
        if (position.after) {
          const afterIndex = itemWithoutSelf.findIndex(c => c.id === position.after)
          newOrder = [
            ...itemWithoutSelf.slice(0, afterIndex + 1),
            { ...existing, connectionFolderId: targetFolderId },
            ...itemWithoutSelf.slice(afterIndex + 1)
          ]
        } else if (position.before) {
          const beforeIndex = itemWithoutSelf.findIndex(c => c.id === position.before)
          newOrder = [
            ...itemWithoutSelf.slice(0, beforeIndex),
            { ...existing, connectionFolderId: targetFolderId },
            ...itemWithoutSelf.slice(beforeIndex)
          ]
        } else {
          // { before: null } means first position
          newOrder = [{ ...existing, connectionFolderId: targetFolderId }, ...itemWithoutSelf]
        }
      } else {
        // Numeric position - insert at that index
        newOrder = [...itemWithoutSelf]
        newOrder.splice(position, 0, { ...existing, connectionFolderId: targetFolderId })
      }

      // Assign sequential positions
      const updates = newOrder.map((c, idx) => ({
        ...c,
        position: idx + 1
      }))

      // Snapshot affected items before mutation (upsert mutates in-place via Object.assign)
      const affectedIds = new Set(updates.map(c => c.id))
      const snapshot = context.state.items
        .filter(c => affectedIds.has(c.id))
        .map(c => ({ ...c }))

      // Optimistic update
      await context.dispatch('mutate', { type: 'upsert', data: updates })

      try {
        // Save all items
        const saved = await Promise.all(
          updates.map(c => Vue.prototype.$util.send('appdb/saved/save', { obj: c }))
        )
        await context.dispatch('mutate', { type: 'upsert', data: saved })
      } catch (e) {
        // Revert optimistic update using pre-mutation snapshots
        await context.dispatch('mutate', { type: 'upsert', data: snapshot })
        throw e
      }

      return item.id
    },
    async loadLinkedSavedConnectionIds(context) {
      const used = context.rootGetters['data/usedconnections/orderedUsedConfigs'];
      if (!used) return;
      const ids = used.map((u) => u.connectionId);

      context.commit('linkedSavedConnectionIds', ids);
    },
    async loadLinkedSavedConnections(context) {
      await context.dispatch('loadLinkedSavedConnectionIds');

      const loadedIds = context.state.items.map((c) => c.id);
      const missingIds = _.difference(_.compact(context.state.linkedSavedConnectionIds), loadedIds);
      if (missingIds.length === 0) return;

      await context.dispatch('load', {
        params: { ids: missingIds },
        replaceIf: (item: IConnection) => missingIds.includes(item.id),
      });
    },
    async loadByParentIds(context, parentIds: number[]) {
      if (context.state.linkedSavedConnectionIds?.length === 0) {
        await context.dispatch('loadLinkedSavedConnectionIds');
      }

      let persistentIds = [];
      if (!_.isNil(context.state.linkedSavedConnectionIds)) {
        persistentIds = context.state.linkedSavedConnectionIds;
      }

      return await context.dispatch('loadWithOptions', {
        parentIds,
        persistentIds
      });
    },
    async unloadByParentIds(context, parentIds: number[]) {
      const persistentIds = context.state.linkedSavedConnectionIds ?? [];
      return context.dispatch('unloadWithOptions', {
        parentIds,
        persistentIds
      });
    }
  },
  getters: {
    filteredConnections(state) {
      if (!state.filter) {
        return state.items;
      }

      const startsWithFilter = _(state.items)
        .filter((item) => _.startsWith(item.name.toLowerCase(), state.filter))
        .value();

      const containsFilter = _(state.items)
        .difference(startsWithFilter)
        .filter((item) => item.name.toLowerCase().includes(state.filter.toLowerCase()))
        .value();

      return _.concat(startsWithFilter, containsFilter);
    }
  }

}
