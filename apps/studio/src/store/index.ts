import _ from 'lodash'
import Vue from 'vue'
import Vuex from 'vuex'
import Noty from 'noty'

import ExportStoreModule from './modules/exports/ExportStoreModule'
import SettingStoreModule from './modules/settings/SettingStoreModule'
import { Routine, SupportedFeatures, TableOrView } from "../lib/db/models"
import { IDbConnectionPublicServer } from '../lib/db/serverTypes'
import { CoreTab, EntityFilter } from './models'
import { entityFilter } from '../lib/db/sql_tools'
import { BeekeeperPlugin } from '../plugins/BeekeeperPlugin'

import RawLog from '@bksLogger'
import { Dialect, DialectTitles, dialectFor } from '@shared/lib/dialects/models'
import { PinModule } from './modules/PinModule'
import { getDialectData } from '@shared/lib/dialects'
import { SearchModule } from './modules/SearchModule'
import { IWorkspace, LocalWorkspace } from '@/common/interfaces/IWorkspace'
import { IConnection } from '@/common/interfaces/IConnection'
import { DataModules } from '@/store/DataModules'
import { TabModule } from './modules/TabModule'
import { HideEntityModule } from './modules/HideEntityModule'
import { TableLengthModule, TableLengthState } from './modules/TableLengthModule'
import { PinConnectionModule } from './modules/PinConnectionModule'
import { ThemesModule } from './modules/themes'
import { ElectronUtilityConnectionClient } from '@/lib/utility/ElectronUtilityConnectionClient'

import { SmartLocalStorage } from '@/common/LocalStorage'

import { LicenseModule } from './modules/LicenseModule'
import { CredentialsModule, WSWithClient } from './modules/CredentialsModule'
import { UserEnumsModule } from './modules/UserEnumsModule'
import MultiTableExportStoreModule from './modules/exports/MultiTableExportModule'
import ImportStoreModule from './modules/imports/ImportStoreModule'
import { BackupModule } from './modules/backup/BackupModule'
import { CloudClient } from '@/lib/cloud/CloudClient'
import { ConnectionTypes, SnowflakeAuthType, SurrealAuthType } from '@/lib/db/types'
import { recordConnectionFeatureUse } from '@/lib/paidFeatures'
import { SidebarModule, State as SidebarState } from './modules/SidebarModule'
import { isAuthError } from '@/common/utils'
import { isVersionLessThanOrEqual, parseVersion } from '@/common/version'
import { PopupMenuModule } from './modules/PopupMenuModule'
import { WebPluginManagerStatus } from '@/services/plugin'
import { MenuBarModule } from './modules/MenuBarModule'
import { PluginsModule, PluginsState } from './modules/plugins'
import { VimStoreModule } from './modules/VimStoreModule'
import { pluralize } from '@/vendor/pluralize'


const log = RawLog.scope('store/index')

const tablesMatch = (t: TableOrView, t2: TableOrView) => {
  return t2.name === t.name &&
    t2.schema === t.schema &&
    t2.entityType === t.entityType
}

function shouldPromptCockroachJwt(config: Nullable<IConnection>) {
  return config?.connectionType === 'cockroachdb' &&
    !!config?.options?.jwtAuthEnabled &&
    !config?.password;
}

function shouldPromptSnowflakeMFA(config: Nullable<IConnection>) {
  return config?.connectionType === 'snowflake' &&
    config?.snowflakeOptions.authType === SnowflakeAuthType.MFACode;
}

async function resolveEphemeralValues(config: IConnection): Promise<IConnection | null> {
  if (shouldPromptCockroachJwt(config)) {
    const { token, cancelled } = await BeekeeperPlugin.promptJwtToken(
      BeekeeperPlugin.buildConnectionName(config)
    );

    if (cancelled) return null;

    const resolvedConfig = _.cloneDeep(config);

    resolvedConfig.password = token;
    return resolvedConfig;
  } else if (shouldPromptSnowflakeMFA(config)) {
    const { passcode, cancelled } = await BeekeeperPlugin.promptSnowflakeMFAPasscode();

    if (cancelled) return null;

    const resolvedConfig = _.cloneDeep(config);

    resolvedConfig.snowflakeOptions.passcode = passcode;
    return resolvedConfig;
  }

  return config;
}

export interface State {
  connection: ElectronUtilityConnectionClient,
  usedConfig: Nullable<IConnection>,
  server: Nullable<IDbConnectionPublicServer>,
  connected: boolean,
  connecting: boolean,
  connectionType: Nullable<string>,
  supportedFeatures: Nullable<SupportedFeatures>,
  database: Nullable<string>,
  databaseList: string[],
  tables: TableOrView[],
  routines: Routine[],
  entityFilter: EntityFilter,
  columnsLoading: string,
  tablesLoading: string,
  tablesInitialLoaded: boolean,
  username: Nullable<string>,
  menuActive: boolean,
  activeTab: Nullable<CoreTab>,
  selectedSidebarItem: Nullable<string>,
  workspaceId: number,
  storeInitialized: boolean,
  windowTitle: string,
  defaultSchema: string,
  versionString: string,
  connError: string
  expandFKDetailsByDefault: boolean,

  // SurrealDB only
  namespace: Nullable<string>,
  namespaceList: string[],

  pluginManagerStatus: WebPluginManagerStatus,

  // Non-fatal ~/.ssh/config issues from the most recent connect/test, surfaced
  // by the connection component as a warning toast.
  sshConfigWarnings: string[],

  /** Set by VueX module */
  plugins?: PluginsState,

  /** Set by VueX module. */
  sidebar?: SidebarState

  /** Set by VueX module. */
  tableLengths?: TableLengthState
}

Vue.use(Vuex)
// const vuexFile = new VueXPersistence()

const store = new Vuex.Store<State>({
  modules: {
    exports: ExportStoreModule,
    settings: SettingStoreModule,
    themes: ThemesModule,
    pins: PinModule,
    tabs: TabModule,
    search: SearchModule,
    licenses: LicenseModule,
    credentials: CredentialsModule,
    hideEntities: HideEntityModule,
    userEnums: UserEnumsModule,
    pinnedConnections: PinConnectionModule,
    multiTableExports: MultiTableExportStoreModule,
    imports: ImportStoreModule,
    backups: BackupModule,
    sidebar: SidebarModule,
    popupMenu: PopupMenuModule,
    menuBar: MenuBarModule,
    plugins: PluginsModule,
    vim: VimStoreModule,
    tableLengths: TableLengthModule,
  },
  state: {
    connection: new ElectronUtilityConnectionClient(),
    usedConfig: null,
    server: null,
    connected: false,
    connecting: false,
    sshConfigWarnings: [],
    connectionType: null,
    supportedFeatures: null,
    database: null,
    databaseList: [],
    tables: [],
    routines: [],
    entityFilter: {
      filterQuery: undefined,
      showTables: true,
      showRoutines: true,
      showViews: true,
      showPartitions: false
    },
    tablesLoading: null,
    columnsLoading: null,
    tablesInitialLoaded: false,
    username: null,
    menuActive: false,
    activeTab: null,
    selectedSidebarItem: null,
    workspaceId: LocalWorkspace.id,
    storeInitialized: false,
    windowTitle: 'Beekeeper Studio',
    defaultSchema: null,
    versionString: null,
    connError: null,
    expandFKDetailsByDefault: SmartLocalStorage.getBool('expandFKDetailsByDefault'),
    namespace: null,
    namespaceList: [],
    pluginManagerStatus: "initializing",
  },

  getters: {
    defaultSchema(state) {
      return state.defaultSchema;
    },
    friendlyConnectionType(state) {
      return ConnectionTypes.find((ct) => ct.value == state.connectionType)?.name ?? "Default Connection"
    },
    workspace(state, getters): IWorkspace {
      if (state.workspaceId === LocalWorkspace.id) return LocalWorkspace

      const workspaces: WSWithClient[] = getters['credentials/workspaces']
      const result = workspaces.find(({workspace }) => workspace.id === state.workspaceId)

      if (!result) return LocalWorkspace
      return result.workspace
    },
    isCloud(state: State) {
      return state.workspaceId !== LocalWorkspace.id
    },
    workspaceEmail(_state: State, getters): string | null {
      return getters.cloudClient?.options?.email || null
    },
    pollError(state) {
      return DataModules.map((module) => {
        const pollError = state[module.path]['pollError']
        return pollError || null
      }).find((e) => !!e)
    },
    cloudClient(state: State, getters): CloudClient | null {
      if (state.workspaceId === LocalWorkspace.id) return null

      const workspaces: WSWithClient[] = getters['credentials/workspaces']
      const result = workspaces.find(({workspace}) => workspace.id === state.workspaceId)
      if (!result) return null
      return result.client.cloneWithWorkspace(result.workspace.id)

    },
    dialect(state: State): Dialect | null {
      if (!state.usedConfig) return null
      return dialectFor(state.usedConfig.connectionType)
    },
    dialectTitle(_state: State, getters): string {
      return DialectTitles[getters.dialect] || getters.dialect || 'Unknown'
    },
    dialectData(_state: State, getters) {
      return getDialectData(getters.dialect)
    },
    selectedSidebarItem(state) {
      return state.selectedSidebarItem
    },
    filteredTables(state) {
      return entityFilter(state.tables, state.entityFilter);
    },
    filteredRoutines(state) {
      return entityFilter(state.routines, state.entityFilter)
    },
    schemaTables(state, g){
      // if no schemas, just return a single schema
      if (_.chain(state.tables).map('schema').uniq().value().length <= 1) {
        return [{
          schema: g.schemas[0] || null,
          skipSchemaDisplay: g.schemas.length < 2,
          tables: g.filteredTables,
          routines: g.filteredRoutines
        }]
      }
      const obj = _.chain(g.filteredTables).groupBy('schema').value()
      const routines = _.groupBy(g.filteredRoutines, 'schema')

      for (const key in routines) {
        if (!obj[key]) {
            obj[key] = [];
        }
      }

      return _(obj).keys().map(k => {
        return {
          schema: k,
          tables: obj[k],
          routines: routines[k] || []
        }
      }).orderBy(o => {
        // TODO: have the connection provide the default schema, hard-coded to public by default
        if (o.schema === 'public') return '0'
        return o.schema
      }).value()
    },
    tablesHaveSchemas(_state, getters) {
      return getters.schemas.length > 1
    },
    connectionColor(state) {
      return state.usedConfig?.labelColor ?? 'default'
    },
    schemas(state) {
      if (state.tables.find((t) => !!t.schema)) {
        return _.uniq(state.tables.map((t) => t.schema));
      }
      return []
    },
    minimalMode(_state, getters) {
      return getters['settings/minimalMode']
    },
    // TODO (@day): this may need to be removed
    versionString(state) {
      return state.server.versionString();
    },
    isCommunity(_state, _getters, _rootState, rootGetters) {
      return rootGetters['licenses/isCommunity']
    },
    isUltimate(_state, _getters, _rootState, rootGetters) {
      return rootGetters['licenses/isUltimate']
    },
    isTrial(_state, _getters, _rootState, rootGetters) {
      return rootGetters['licenses/isTrial']
    },
    isLifetime(_state, _getters, _rootState, rootGetters) {
      return rootGetters['licenses/isLifetime']
    },
    canAccessCloudWorkspaces(_state, _getters, _rootState, rootGetters) {
      return rootGetters['licenses/canAccessCloudWorkspaces']
    },
    expandFKDetailsByDefault(state) {
      return state.expandFKDetailsByDefault
    },
    onboardingNotyShown(_state, getters) {
      return !_.isEmpty(getters["settings/settings"]["onboardingNotyShown"]?.value);
    },
    aiShellHintShown(_state, getters) {
      return !_.isEmpty(getters["settings/settings"]["tabDropdownAIShellHintShown"]?.value);
    },
    aiShellAvailable(_state, getters) {
      return getters["tabs/newTabDropdownItems"].some(
        ({ config }) => config.pluginId === "bks-ai-shell"
      );
    },
    erDiagramAvailable(_state, getters) {
      const items = getters["popupMenu/getPluginMenuItems"]("structure.statusbar");
      return items.some((item) => item.slug === "bks-er-diagram-showOneTable");
    }
  },
  mutations: {
    storeInitialized(state, b: boolean) {
      state.storeInitialized = b
    },
    workspaceId(state, id: number) {
      state.workspaceId = Number(id)
    },
    selectSidebarItem(state, item: string) {
      state.selectedSidebarItem = item
    },
    entityFilter(state, filter) {
      state.entityFilter = filter
    },
    filterQuery(state, str: string) {
      state.entityFilter.filterQuery = str
    },
    showTables(state) {
      state.entityFilter.showTables = !state.entityFilter.showTables
    },
    showViews(state) {
      state.entityFilter.showViews = !state.entityFilter.showViews
    },
    showRoutines(state) {
      state.entityFilter.showRoutines = !state.entityFilter.showRoutines
    },
    showPartitions(state) {
      state.entityFilter.showPartitions = !state.entityFilter.showPartitions
    },
    tabActive(state, tab: CoreTab) {
      state.activeTab = tab
    },
    menuActive(state, value) {
      state.menuActive = !!value
    },
    setUsername(state, name) {
      state.username = name
    },
    newConnection(state, config: Nullable<IConnection>) {
      state.usedConfig = config
      state.database = config?.defaultDatabase
      state.namespace = config?.surrealDbOptions?.namespace;
    },
    // this shouldn't be used at all
    clearConnection(state) {
      state.usedConfig = null
      state.connected = false
      state.supportedFeatures = null
      state.server = null
      state.database = null
      state.connectionType = null
      state.defaultSchema = null
      state.versionString = null
      state.databaseList = []
      state.namespace = null
      state.namespaceList = []
      state.tables = []
      state.routines = []
      if (state.tableLengths) {
        state.tableLengths.counts = {}
        state.tableLengths.fetching = {}
      }
      state.entityFilter = {
        filterQuery: undefined,
        showTables: true,
        showViews: true,
        showRoutines: true,
        showPartitions: false
      }
    },
    database(state, database: string) {
      state.database = database
    },
    databaseList(state, dbs: string[]) {
      state.databaseList = dbs
    },
    namespaceList(state, nss: string[]) {
      state.namespaceList = nss;
    },
    namespace(state, namespace: string) {
      state.namespace = namespace;
    },
    unloadTables(state) {
      state.tables = []
      state.tablesInitialLoaded = false
    },
    tables(state, tables: TableOrView[]) {
      if(state.tables.length === 0) {
        state.tables = tables
      } else {
        // TODO: make this not O(n^2)
        const result = tables.map((t) => {
          t.columns ||= []
          const existingIdx = state.tables.findIndex((st) => tablesMatch(st, t))
          if (existingIdx >= 0) {
            const existing = state.tables[existingIdx]
            Object.assign(existing, t)
            return existing
          } else {
            return t
          }
        })
        state.tables = result
      }

      if (!state.tablesInitialLoaded) state.tablesInitialLoaded = true

    },
    table(state, table: TableOrView) {
      const existingIdx = state.tables.findIndex((st) => tablesMatch(st, table))
      if (existingIdx >= 0) {
        Vue.set(state.tables, existingIdx, table)
      } else {
        state.tables = [...state.tables, table]
      }
    },
    routines(state, routines) {
      state.routines = Object.freeze(routines)
    },
    columnsLoading(state, value: string) {
      state.columnsLoading = value
    },
    tablesLoading(state, value: string) {
      state.tablesLoading = value
    },
    updateWindowTitle(state, title: string) {
      state.windowTitle = title
    },
    defaultSchema(state, defaultSchema: string) {
      state.defaultSchema = defaultSchema;
    },
    connectionType(state, connectionType: string) {
      state.connectionType = connectionType;
    },
    connected(state, connected: boolean) {
      state.connected = connected;
    },
    connecting(state, connecting: boolean) {
      state.connecting = connecting;
    },
    supportedFeatures(state, features: SupportedFeatures) {
      state.supportedFeatures = features;
    },
    versionString(state, versionString: string) {
      state.versionString = versionString;
    },
    setConnError(state, err: string) {
      state.connError = err;
    },
    expandFKDetailsByDefault(state, value: boolean) {
      state.expandFKDetailsByDefault = value
    },
    webPluginManagerStatus(state, status: WebPluginManagerStatus) {
      state.pluginManagerStatus = status
    },
    sshConfigWarnings(state, warnings: string[]) {
      state.sshConfigWarnings = warnings || []
    },
  },
  actions: {
    async test(context, config: IConnection) {
      context.commit('sshConfigWarnings', []);
      const resolvedConfig = await resolveEphemeralValues(config);
      if (!resolvedConfig) return false;

      // ~/.ssh/config warnings go to the store; the component watches and surfaces them.
      const warnings = await Vue.prototype.$util.send('conn/test', { config: resolvedConfig, osUser: context.state.username });
      context.commit('sshConfigWarnings', warnings);
      return true;
    },

    async fetchUsername(context) {
      const name = await window.main.fetchUsername();
      context.commit('setUsername', name)
    },

    async openUrl(context, { url, auth }: { url: string, auth?: { input: string; mode: 'pin'; }}) {
      const conn = await Vue.prototype.$util.send('appdb/saved/parseUrl', { url });
      await context.dispatch('connect', { config: conn, auth })
    },

    updateWindowTitle(context) {
      const config = context.state.usedConfig
      let title = config
        ? `${BeekeeperPlugin.buildConnectionName(config, context.state.database)} - Beekeeper Studio`
        : 'Beekeeper Studio'
      if (context.getters.isTrial && context.getters.isUltimate) {
        const days = context.rootGetters['licenses/licenseDaysLeft']
        title += ` - Free Trial (${pluralize('day', days, true)} left)`
      }
      if (context.getters.isCommunity) {
        title += ' - Free Version'
      }
      context.commit('updateWindowTitle', title)
      window.main.setWindowTitle(title);
    },

    /**
     * The connect that just succeeded created the SQLite file, so the Create
     * flag has done its job. Clear it, so a later connect refuses the path
     * again if the file goes missing. The stored copy is saved rather than
     * `config`, which may hold form edits the user never saved.
     */
    async clearCreateDatabaseFile(context, config: IConnection) {
      config.options = { ...config.options, createDatabaseFile: false }
      if (_.isNil(config.id)) return

      const saved: IConnection = context.state['data/connections'].items.find((c) => c.id === config.id)
      if (saved?.options?.createDatabaseFile) {
        await context.dispatch('data/connections/save', {
          ...saved,
          options: { ...saved.options, createDatabaseFile: false }
        })
      }
    },

    async saveConnection(context, config: IConnection) {
      await context.dispatch('data/connections/save', config)
      const isConnected = !!context.state.server
      if(isConnected) context.dispatch('updateWindowTitle', config)
    },

    async connect(context, { config, auth }: { config: IConnection, auth?: { input: string; mode: 'pin'; }}) {
      // A second connect while one is pending would race it for the single
      // utility-process connection slot: whichever attempt finishes last wins
      // state, and a stale failure surfaces its error over the winner's session.
      if (context.state.connecting) {
        throw new Error('A connection attempt is already in progress');
      }
      context.commit('connecting', true);
      try {
        context.commit('sshConfigWarnings', []);
        const resolvedConfig = await resolveEphemeralValues(config);
        if (!resolvedConfig) return false;

        if (!context.state.username) {
          throw new Error("No username provided")
        }

        await Vue.prototype.$util.send('conn/create', { config: resolvedConfig, auth, osUser: context.state.username })

        // The server connection exists from here on: any bootstrap failure
        // below must tear it down and rethrow, so the caller stays on the
        // connection screen with the error instead of landing in a
        // half-connected core interface.
        try {
          const defaultSchema = await context.state.connection.defaultSchema();
          const supportedFeatures = await context.state.connection.supportedFeatures();
          const versionString = await context.state.connection.versionString();

          const serverConfig = await Vue.prototype.$util.send('conn/getServerConfig');
          context.commit('sshConfigWarnings', serverConfig?.sshConfigWarnings || []);

          // conn/create recorded the use; pick up the new/updated recent row
          await context.dispatch('data/usedconnections/load')

          context.commit('defaultSchema', defaultSchema);
          context.commit('connectionType', config.connectionType);
          context.commit('supportedFeatures', supportedFeatures);
          context.commit('versionString', versionString);
          // `usedConfig` is what the connected UI is keyed on (the connection
          // button, the window title, tab history), so it is committed before
          // `connected` - otherwise the core interface renders with no
          // connection. Watchers on it must be `immediate` for the same reason.
          context.commit('newConnection', resolvedConfig)

          // `connected` is the switch between the connection screen and the
          // core interface. Entity loading below deliberately runs after it so
          // the sidebar can show its own "Loading tables..." state instead of
          // stalling on the connection screen; a failure there still rolls the
          // whole connection back.
          window.main.enableConnectionMenuItems();
          context.commit('connected', true);
          context.dispatch('updateWindowTitle', resolvedConfig)
          // Premium engines and enterprise auth are paid features; the
          // trial-ended dialog leads with what was actually used.
          recordConnectionFeatureUse(resolvedConfig)

          if (supportedFeatures.backups) {
            context.dispatch('backups/setConnectionConfigs', { config: resolvedConfig, supportedFeatures, serverConfig });
          }

          if (resolvedConfig.connectionType === 'surrealdb' &&
            resolvedConfig.surrealDbOptions?.authType === SurrealAuthType.Root) {
            await context.dispatch('updateNamespaceList');
          }
          await context.dispatch('updateDatabaseList')
          await context.dispatch('updateTables')
          await context.dispatch('updateRoutines')
        } catch (ex) {
          log.error("Connection failed after the connection was opened, disconnecting", ex)
          await context.dispatch('rollbackConnection')
          throw ex
        }

        // Post-connect housekeeping - failures here shouldn't kick the user
        // back out of an otherwise working connection.
        try {
          await Vue.prototype.$util.send('appdb/tabhistory/clearDeletedTabs', { workspaceId: context.state.usedConfig.workspaceId, connectionId: context.state.usedConfig.id })
          await context.dispatch('checkVersion');
          if (config.options?.createDatabaseFile) {
            await context.dispatch('clearCreateDatabaseFile', config)
          }
        } catch (ex) {
          log.error('post-connect housekeeping failed', ex)
        }
        return true;
      } finally {
        context.commit('connecting', false);
      }
    },
    /**
     * Return the app to a clean disconnected state after `connect` fails partway
     * through. Closes the backend connection that `conn/create` already opened and
     * undoes any commits made, so the user lands back on the connection screen
     * instead of an empty core interface.
     */
    async rollbackConnection(context) {
      try {
        await Vue.prototype.$util.send('conn/disconnect');
      } catch (ex) {
        log.error("Error disconnecting a failed connection", ex)
      }

      try {
        await Vue.prototype.$util.send('conn/clearConnection');
      } catch (ex) {
        log.error("Error clearing a failed connection", ex)
      }

      window.main.disableConnectionMenuItems();
      context.commit('clearConnection')
      context.commit('newConnection', null)
      await context.dispatch('updateWindowTitle')
    },
    async checkVersion(context) {
      const data = context.getters['dialectData'];
      if (data?.versionWarnings && data?.versionWarnings.length > 0) {
        const version = context.state['versionString'];
        const parsed = parseVersion(version);

        for (const warning of data.versionWarnings) {
          if (!isVersionLessThanOrEqual(warning.minVersion, parsed)) {
            Vue.prototype.$noty.warning(warning.warning, { timeout: 5000 })
          }
        }
      }
    },
    async reconnect(context, options?: { silent?: boolean }) {
      if (!context.state.connection) return false;

      if (shouldPromptCockroachJwt(context.state.usedConfig)) {
        return await context.dispatch('connect', { config: context.state.usedConfig });
      }

      let notyClosed = false;
      const noty: Nullable<Noty> = options?.silent
        ? null
        : Vue.prototype.$noty.info('Reconnecting...', {
          timeout: false,
          killer: 'reconnecting',
          queue: 'reconnecting',
          callbacks: {
            onClose: () => (notyClosed = true),
          },
        })

      try {
        await context.state.connection.connect();
        if (notyClosed) {
          Vue.prototype.$noty.success('Connected')
        } else {
          noty?.setText('Connected')
          noty?.setType('success')
          noty?.setTimeout(2000)
        }
        return true;
      } catch (err) {
        noty?.close()

        if (isAuthError(err)) {
          const prompted = await context.dispatch('promptUpdatePasswordAndReconnect');
          if (prompted) {
            return true;
          }
        }

        if (!options?.silent) {
          Vue.prototype.$noty.error('Reconnection failed. Would you like to try again?', {
            timeout: false,
            closeWith: ['button'],
            killer: 'reconnecting',
            queue: 'reconnecting',
            buttons: [
              Noty.button('Close', 'btn btn-flat', (noty) => noty.close()),
              Noty.button('Update Password', 'btn btn-secondary', async (noty) => {
                noty.close()
                await context.dispatch('promptUpdatePasswordAndReconnect')
              }),
              Noty.button('Reconnect', 'btn btn-primary', (noty) => {
                noty.close()
                context.dispatch('reconnect')
              }),
            ],
          })
        }
        throw err
      }
    },
    async promptUpdatePasswordAndReconnect(context): Promise<boolean> {
      const config = context.state.usedConfig;
      const connectionName = config ? BeekeeperPlugin.buildConnectionName(config) : undefined;
      const { password, cancelled } = await BeekeeperPlugin.promptConnectionPassword(connectionName);
      if (cancelled || !password) {
        return false;
      }

      await context.dispatch('updateConnectionPassword', password);

      try {
        return await context.dispatch('reconnect');
      } catch (e) {
        log.error('Reconnection attempt with new password failed', e);
        return false;
      }
    },
    async updateConnectionPassword(context, password: string) {
      await Vue.prototype.$util.send('conn/updatePassword', { password });

      const config = context.state.usedConfig;
      if (config) {
        config.password = password;
        if (config.id) {
          const saved: IConnection = context.state['data/connections']?.items?.find((c: IConnection) => c.id === config.id);
          if (saved) {
            await context.dispatch('data/connections/save', {
              ...saved,
              password,
            });
          }
        }
      }
    },
    async disconnect(context) {
      if (context.state.connection) {
        try {
          await context.state.connection.disconnect();
        } catch (e) {
          log.error('Error disconnecting from the driver', e)
        }
      }

      try {
        await Vue.prototype.$util.send('conn/clearConnection')
      } catch (e) {
        log.error('Error clearing the utility-side connection state', e)
      }

      window.main.disableConnectionMenuItems();

      context.commit('clearConnection')
      context.commit('newConnection', null)
      await context.dispatch('updateWindowTitle')
      await context.dispatch('refreshConnections')
    },
    async syncDatabase(context) {
      await context.state.connection.syncDatabase();
    },
    async changeDatabase(context, newDatabase: string) {
      log.info("Pool changing database to", newDatabase)

      let databaseForServer = newDatabase;
      if (context.state.connectionType === 'surrealdb') {
        databaseForServer = `${context.state.namespace}::${newDatabase || ''}`;
      }

      await Vue.prototype.$util.send('conn/changeDatabase', { newDatabase: databaseForServer });
      context.commit('database', newDatabase)
      await context.dispatch('updateWindowTitle')
      await context.dispatch('tableLengths/clear')
      await context.dispatch('updateTables')
      await context.dispatch('updateDatabaseList')
      await context.dispatch('updateRoutines')
    },
    async changeNamespace(context, newNamespace: string) {
      if (newNamespace === context.state.namespace) return;
      log.info("Pool changing namespace to ", newNamespace);

      const dbs = await context.state.connection.listDatabases({ namespace: newNamespace });
      log.info("DatabaseList:::", dbs)
      context.commit('databaseList', dbs);
      context.commit('namespace', newNamespace);
      context.commit('database', null);
      await context.dispatch('updateWindowTitle');
      context.commit('tables', []);
      context.commit('routines', []);
      await context.dispatch('tableLengths/clear');
    },

    async updateTableColumns(context, table: TableOrView) {
      log.debug('actions/updateTableColumns', table.name)
      try {
        // FIXME: We should record which table we are loading columns for
        //        so that we know where to show this loading message. Not just
        //        show it for all tables.
        context.commit("columnsLoading", "Loading columns...")
        const columns = (table.entityType === 'materialized-view' ?
            await context.state.connection.listMaterializedViewColumns(table.name, table.schema) :
            await context.state.connection.listTableColumns(table.name, table.schema));

        const updated = _.xorWith(table.columns, columns, _.isEqual)
        log.debug('Should I update table columns?', updated)
        if (updated?.length) {
          context.commit('table', { ...table, columns })
        }
      } finally {
        context.commit("columnsLoading", null)
      }
    },
    async updateDatabaseList(context) {
      const databaseList = await context.state.connection.listDatabases();
      log.info("databaseList: ", databaseList)
      context.commit('databaseList', databaseList)
    },
    async updateNamespaceList(context) {
      // Just reuse listSchemas cause we don't use it and it's kinda comparable, may be a not great idea
      const namespaceList = await context.state.connection.listSchemas();
      log.info("namespaceList: ", namespaceList);
      context.commit("namespaceList", namespaceList);
    },
    async updateTables(context) {
      // FIXME: We should only load tables for the active/default schema
      //        then we should load new tables when a schema is expanded in the sidebar
      //        or for auto-complete in the editor.
      //        Currently: Loads all tables, regardless of schema
      try {
        const schema = null
        context.commit("tablesLoading", "Loading tables...")
        const onlyTables = await context.state.connection.listTables(schema);
        onlyTables.forEach((t) => {
          t.entityType = 'table'
        })
        const views = await context.state.connection.listViews(schema);
        views.forEach((v) => {
          v.entityType = 'view'
        })

        const materialized = await context.state.connection.listMaterializedViews(schema);
        materialized.forEach(v => v.entityType = 'materialized-view')
        const tables = onlyTables.concat(views).concat(materialized)

        // FIXME (matthew): We're doing another loop here for no reason
        // so we're looping n*2 times
        // Also this is a little duplicated from `updateTableColumns`, but it doesn't make sense
        // to dispatch that separately as it causes blinking tabletable state.
        for (const table of tables) {
          const match = context.state.tables.find((st) => tablesMatch(st, table))
          if (match?.columns?.length > 0) {
            table.columns = (table.entityType === 'materialized-view' ?
              await context.state.connection?.listMaterializedViewColumns(table.name, table.schema) :
              await context.state.connection?.listTableColumns(table.name, table.schema)) || []
          }
        }
        context.commit("tablesLoading", `Loading ${tables.length} tables`)

        context.commit('tables', tables)
      } finally {
        context.commit("tablesLoading", null)
      }
    },
    async updateRoutines(context) {
      const routines: Routine[] = await context.state.connection.listRoutines(null);
      routines.forEach((r) => r.entityType = 'routine')
      context.commit('routines', routines)
    },
    setFilterQuery: _.debounce(function (context, filterQuery) {
      context.commit('filterQuery', filterQuery)
    }, 500),
    async pinTable(context, table) {
      table.pinned = true
      context.commit('addPinned', table)
    },
    async unpinTable(context, table) {
      table.pinned = false
      context.commit('removePinned', table)
    },
    async pinRoutine(context, routine: Routine) {
      routine.pinned = true
      context.commit('addPinned', routine)
    },
    async unpinRoutine(context, routine: Routine) {
      routine.pinned = true
      context.commit('addPinned', routine)
    },
    async menuActive(context, value) {
      context.commit('menuActive', value)
    },
    async tabActive(context, value: CoreTab) {
      context.commit('tabActive', value)
    },
    async initializeConnectionTree(context) {
      await Promise.all([
        context.dispatch('data/connectionFolders/refresh', []),
        context.dispatch('data/connections/refresh', []),
      ]);

      const folderIds = context.state['data/connectionFolders'].items
        .filter((folder) => folder.default)
        .map((folder) => folder.id)
      // the default folders start out expanded
      context.commit('sidebar/connections/expandedIds', folderIds)

      await Promise.all([
        context.dispatch('data/connectionFolders/loadByParentIds', folderIds),
        context.dispatch('data/connections/loadByParentIds', folderIds),
      ])
    },
    async initializeQueryTree(context) {
      await Promise.all([
        context.dispatch('data/queryFolders/refresh', []),
        context.dispatch('data/queries/refresh', []),
      ]);

      const expandedFolderIds = context.state['data/queryFolders'].items
        .filter((folder) => folder.default)
        .map((folder) => folder.id)
      // the default folders start out expanded
      context.commit('sidebar/queries/expandedIds', expandedFolderIds)

      await Promise.all([
        context.dispatch('data/queryFolders/loadByParentIds', expandedFolderIds),
        context.dispatch('data/queries/loadByParentIds', expandedFolderIds),
      ])
    },
    async refreshConnections(context) {
      const expandedIds = context.state.sidebar.connections.expandedIds
      await Promise.all([
        context.dispatch('data/connectionFolders/refresh', expandedIds),
        context.dispatch('data/connections/refresh', expandedIds),
      ])

      await context.dispatch('pinnedConnections/loadPins');
      await context.dispatch('pinnedConnections/reorder');
    },
    async refreshQueries(context) {
      const expandedIds = context.state.sidebar.queries.expandedIds
      await Promise.all([
        context.dispatch('data/queryFolders/refresh', expandedIds),
        context.dispatch('data/queries/refresh', expandedIds),
      ])
    },
    async initRootStates(context) {
      await context.dispatch('fetchUsername')
      await context.dispatch('licenses/init')
      await context.dispatch('userEnums/init')
      await context.dispatch('updateWindowTitle')
    },
    licenseEntered(context) {
      context.dispatch('updateWindowTitle')
    },
    toggleFlag(context, { flag, value }: { flag: string, value?: boolean }) {
      if (typeof value === 'undefined') {
        value = !context.state[flag]
      }
      SmartLocalStorage.setBool(flag, value)
      context.commit(flag, value)
      return value
    },
    toggleExpandFKDetailsByDefault(context, value?: boolean) {
      context.dispatch('toggleFlag', { flag: 'expandFKDetailsByDefault', value })
    },
    setOnboardingNotyShown(context) {
      context.dispatch('settings/save', {
        key: 'onboardingNotyShown',
        value: new Date(),
      });
    },
    setAiShellHintShown(context) {
      context.dispatch("settings/save", {
        key: "tabDropdownAIShellHintShown",
        value: new Date(),
      });
    },
  },
  plugins: []
})

export default store
