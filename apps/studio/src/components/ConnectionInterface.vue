<template>
  <div class="interface connection-interface">
    <privacy-banner class="privacyBanner" :privacy-mode="privacyMode" />
    <div class="interface-wrap row">
      <sidebar class="connection-sidebar primary-sidebar" ref="sidebar" v-show="sidebarShown">
        <connection-sidebar
          :selected-config="config"
          @remove="remove"
          @duplicate="duplicate"
          @edit="edit"
          @connect="handleConnect"
          @create="create"
        />
      </sidebar>
      <div ref="content" class="connection-main page-content flex-col" id="page-content">
        <div class="small-wrap expand">
          <div class="card-flat padding" v-if="!isConfigReady">
            <content-placeholder-heading />
          </div>
          <div
            v-else-if="!config.connectionType"
            class="empty-state welcome"
          >
            <h3 class="welcome-title">Welcome to Beekeeper Studio</h3>
            <p>Start by adding new connection.</p>
            <p>Or connection from a URL.</p>
            <div class="actions">
              <button class="btn btn-primary new-connection-btn" @click="create">
                <i class="material-icons">add</i>
                New Connection
              </button>
              <ImportButton :config="config" variant="flat">
                Import from URL
              </ImportButton>
            </div>
          </div>
          <div class="connection-form-card card-flat padding" :class="determineLabelColor" v-else>
            <div class="connection-heading">
              <h3 class="card-title">
                {{ pageTitle }}
              </h3>
              <button
                v-if="isCloud && !isNewConnection && !isPersonal"
                type="button"
                class="btn btn-small share-btn"
                @click="share"
              >
                <i class="material-icons">share</i>
                Share
              </button>
              <ImportButton :config="config" :disabled="editingDisabled">
                Import from URL
              </ImportButton>
            </div>
            <error-alert :error="errors" title="Please fix the following errors" />
            <div v-if="credentialNotice" class="alert alert-info credential-notice">
              <i class="material-icons-outlined">info</i>
              <div>{{ credentialNotice }}</div>
            </div>
            <form @action="submit" v-if="config">
              <div class="connection-type-wrapper">
                <div class="label">
                  Connection Type
                </div>
                <button
                  class="form-control connection-type-btn"
                  type="button"
                  @click="create"
                >
                  <database-icon :type="config.connectionType" />
                  {{ friendlyConnectionType }}
                </button>
              </div>
              <div v-if="config.connectionType && !shouldUpsell">
                <!-- INDIVIDUAL DB CONFIGS -->
                <postgres-form
                  v-if="config.connectionType === 'cockroachdb'"
                  :config="config"
                  :testing="testing"
                  :disabled="editingDisabled"
                />
                <mysql-form
                  v-else-if="['mysql', 'mariadb', 'tidb', 'starrocks'].includes(config.connectionType)"
                  :config="config"
                  :testing="testing"
                  :disabled="editingDisabled"
                />
                <bedrock-form
                  v-else-if="config.connectionType === 'bedrock'"
                  :config="config"
                  :testing="testing"
                  :disabled="editingDisabled"
                />
                <postgres-form
                  v-else-if="['postgresql', 'greengage'].includes(config.connectionType)"
                  :config="config"
                  :testing="testing"
                  :disabled="editingDisabled"
                />
                <redshift-form
                  v-else-if="config.connectionType === 'redshift'"
                  :config="config"
                  :testing="testing"
                  :disabled="editingDisabled"
                />
                <sqlite-form
                  v-else-if="config.connectionType === 'sqlite'"
                  :config="config"
                  :testing="testing"
                  :disabled="editingDisabled"
                />
                <sql-server-form
                  v-else-if="config.connectionType === 'sqlserver'"
                  :config="config"
                  :testing="testing"
                  :disabled="editingDisabled"
                  @error="connectionError = $event"
                />
                <big-query-form
                  v-else-if="config.connectionType === 'bigquery'"
                  :config="config"
                  :testing="testing"
                  :disabled="editingDisabled"
                />
                <firebird-form
                  v-else-if="config.connectionType === 'firebird' && isUltimate"
                  :config="config"
                  :testing="testing"
                  :disabled="editingDisabled"
                />
                <oracle-form
                  v-if="config.connectionType === 'oracle' && isUltimate"
                  :config="config"
                  :testing="testing"
                  :disabled="editingDisabled"
                />
                <cassandra-form
                  v-if="['cassandra', 'scylladb'].includes(config.connectionType) && isUltimate"
                  :config="config"
                  :testing="testing"
                  :disabled="editingDisabled"
                />
                <click-house-form
                  v-else-if="config.connectionType === 'clickhouse' && isUltimate"
                  :config="config"
                  :testing="testing"
                  :disabled="editingDisabled"
                />
                <trino-form
                  v-else-if="config.connectionType === 'trino' && isUltimate"
                  :config="config"
                  :testing="testing"
                  :disabled="editingDisabled"
                />
                <lib-sql-form
                  v-else-if="config.connectionType === 'libsql' && isUltimate"
                  :config="config"
                  :testing="testing"
                  :disabled="editingDisabled"
                />
                <mongo-db-form
                  v-else-if="config.connectionType === 'mongodb' && isUltimate"
                  :config="config"
                  :testing="testing"
                  :disabled="editingDisabled"
                />
                <duck-db-form
                  v-else-if="config.connectionType === 'duckdb' && isUltimate"
                  :config="config"
                  :testing="testing"
                  :disabled="editingDisabled"
                />
                <sql-anywhere-form
                  v-else-if="config.connectionType === 'sqlanywhere' && isUltimate"
                  :config="config"
                  :testing="testing"
                  :disabled="editingDisabled"
                />
                <surreal-db-form
                  v-else-if="config.connectionType === 'surrealdb' && isUltimate"
                  :config="config"
                  :testing="testing"
                  :disabled="editingDisabled"
                />
                <redis-form
                  v-else-if="config.connectionType === 'redis'"
                  :config="config"
                  :testing="testing"
                  :disabled="editingDisabled"
                />
                <dynamo-db-form
                  v-else-if="config.connectionType === 'dynamodb' && isUltimate"
                  :config="config"
                  :testing="testing"
                  :disabled="editingDisabled"
                />
                <snowflake-form
                  v-else-if="config.connectionType === 'snowflake' && isUltimate"
                  :config="config"
                  :testing="testing"
                  :disabled="editingDisabled"
                />

                <toggle-form-area
                  v-if="canManageSharing"
                  title="Credential Sharing"
                  class="credential-sharing"
                >
                  <control-row
                    v-for="category in credentialCategories"
                    :key="category.key"
                    :title="`Share ${category.label.toLowerCase()}`"
                  >
                    <x-switch
                      @click.prevent="toggleCredentialSharing(category.key)"
                      :toggled="config[category.key] !== false"
                    />
                  </control-row>
                  <!-- <p class="help text-muted"> -->
                    <!-- Turning sharing off clears the shared value. Turning it on shares the value in this form with everyone who can view the connection. -->
                  <!-- </p> -->
                </toggle-form-area>

                <!-- Set the database up in read only mode (or not, your choice) -->
                <div class="form-group" v-if="!shouldUpsell">
                  <label class="checkbox-group" for="readOnlyMode">
                    <input
                      :disabled="editingDisabled"
                      class="form-control"
                      id="readOnlyMode"
                      type="checkbox"
                      name="readOnlyMode"
                      v-model="config.readOnlyMode"
                    >
                    <span>Read Only Mode</span>
                  </label>
                </div>
                <!-- TEST AND CONNECT -->
                <div v-if="!shouldUpsell" class="test-connect row flex-middle">
                  <span class="expand" />
                  <div class="btn-group">
                    <button
                      :disabled="testing || connecting"
                      class="btn btn-flat"
                      type="button"
                      @click.prevent="testConnection"
                    >
                      Test
                    </button>
                    <button
                      :disabled="testing || connecting"
                      class="btn btn-primary btn-connect"
                      type="submit"
                      @click.prevent="submit"
                    >
                      Connect
                    </button>
                  </div>
                </div>
                <div class="row" v-if="connectionError">
                  <div class="col">
                    <error-alert
                      :error="connectionError"
                      :help-text="errorHelp"
                      :link="errorLink"
                      @close="connectionError = null"
                      :closable="true"
                    />
                  </div>
                </div>
                <SaveConnectionForm
                  v-if="!shouldUpsell"
                  :config="config"
                  :folders="connectionFolders"
                  :disabled="editingDisabled"
                  :save-disabled="editingDisabled && !hasPersonalCredentials"
                  @save="save"
                />
              </div>
            </form>
          </div>
          <upgrade-panel
            v-if="shouldUpsell"
            :feature-name="friendlyConnectionType"
            standalone
            class="connection-upgrade-panel"
          />
          <template v-if="!config.connectionType">
            <div class="pitch" v-if="!isUltimate">
              🌟 <strong>Upgrade</strong> to access the JSON sidebar, AI shell, robust import/export and much more!
              <a href="https://beekeeperstudio.io/pricing" class="">Upgrade</a>.
            </div>
            <div class="pitch" v-else-if="isTrial">
              🌟 <strong>Trial expires {{ $bks.timeAgo(trialLicense.validUntil) }}</strong> Upgrade now to make sure you
              don't lose access.
              <a href="https://beekeeperstudio.io/pricing" class="">Upgrade</a>.
            </div>
            <div class="pitch" v-else>
              🌟 <strong>Make Your Own Plugins!</strong> - Add your own functionality to the app and share it with the community!
              <a href="https://www.beekeeperstudio.io/features/plugins">Learn more</a>
            </div>
          </template>
        </div>

        <small class="app-version">
          <a href="https://www.beekeeperstudio.io/releases/latest">Beekeeper Studio {{ version }}</a>
        </small>
      </div>
    </div>
    <loading-sso-modal v-model="loadingSSOModalOpened" @cancel="loadingSSOCanceled" />
  </div>
</template>

<script lang="ts">
import ConnectionSidebar from './sidebar/ConnectionSidebar.vue'
import MysqlForm from './connection/MysqlForm.vue'
import BedrockForm from './connection/BedrockForm.vue'
import PostgresForm from './connection/PostgresForm.vue'
import RedshiftForm from './connection/RedshiftForm.vue'
import Sidebar from './common/Sidebar.vue'
import SqliteForm from './connection/SqliteForm.vue'
import SqlServerForm from './connection/SqlServerForm.vue'
import SaveConnectionForm from './connection/SaveConnectionForm.vue'
import BigQueryForm from './connection/BigQueryForm.vue'
import FirebirdForm from './connection/FirebirdForm.vue'
import ClickHouseForm from './connection/ClickHouseForm.vue'
import LibSQLForm from './connection/LibSQLForm.vue'
import CassandraForm from './connection/CassandraForm.vue'
import OracleForm from './connection/OracleForm.vue'
import MongoDbForm from './connection/MongoDBForm.vue'
import DuckDbForm from './connection/DuckDBForm.vue'
import SqlAnywhereForm from './connection/SqlAnywhereForm.vue'
import TrinoForm from './connection/TrinoForm.vue'
import SurrealDbForm from './connection/SurrealDBForm.vue'
import RedisForm from './connection/RedisForm.vue'
import DynamoDbForm from './connection/DynamoDBForm.vue'
import SnowflakeForm from './connection/SnowflakeForm.vue'
import Split from 'split.js'
import ImportButton from './connection/ImportButton.vue'
import LoadingSSOModal from '@/components/common/modals/LoadingSSOModal.vue'
import _ from 'lodash'
import ErrorAlert from './common/ErrorAlert.vue'
import rawLog from '@bksLogger'
import { mapGetters, mapState } from 'vuex'
import { dialectFor } from '@shared/lib/dialects/models'
import { escapeHtml } from '@shared/lib/tabulator'
import { findClient } from '@/lib/db/clients'
import { AzureAuthType } from '@/lib/db/types'
import UpgradePanel from '@/components/upsell/UpgradePanel.vue'
import Vue from 'vue'
import { AppEvent } from '@/common/AppEvent'
import { isUltimateType } from '@/common/interfaces/IConnection'
import { SmartLocalStorage } from '@/common/LocalStorage'
import ContentPlaceholderHeading from '@/components/common/loading/ContentPlaceholderHeading.vue'
import { FriendlyErrorHelper } from '@/frontend/utils/FriendlyErrorHelper'
import PrivacyBanner from './PrivacyBanner.vue'
import DatabaseIcon from "@/components/common/DatabaseIcon.vue"
import ToggleFormArea from '@/components/common/ToggleFormArea.vue'
import ControlRow from '@/components/common/ControlRow.vue'
import { CREDENTIAL_CATEGORIES, isCredentialLocked, isPersonal, personalCategories } from '@/lib/cloud/credentialSharing'

const log = rawLog.scope('ConnectionInterface')
// import ImportUrlForm from './connection/ImportUrlForm';

export default Vue.extend({
  components: { ConnectionSidebar, MysqlForm, BedrockForm, PostgresForm, RedshiftForm, CassandraForm, Sidebar, SqliteForm, SqlServerForm, SaveConnectionForm, ImportButton, ErrorAlert, OracleForm, BigQueryForm, FirebirdForm, UpgradePanel, LibSqlForm: LibSQLForm, LoadingSsoModal: LoadingSSOModal, ClickHouseForm, TrinoForm, MongoDbForm, DuckDbForm, SqlAnywhereForm, RedisForm, DynamoDbForm, ContentPlaceholderHeading, SurrealDbForm, PrivacyBanner, SnowflakeForm,
    DatabaseIcon, ToggleFormArea, ControlRow,
  },

  provide() {
    // Functions rather than values so inputs re-read this.config reactively.
    return {
      credentialLocked: (key) => this.isCloud ? isCredentialLocked(this.config, key) : null,
      credentialPersonal: (key) => this.isCloud && isPersonal(this.config, key),
    }
  },

  data() {
    return {
      config: {} as any,
      errors: null,
      connectionError: null,
      errorHelp: null,
      errorLink: null,
      testing: false,
      connecting: false,
      split: null,
      url: null,
      importError: null,
      sidebarShown: true,
      loadingSSOModalOpened: false,
      version: this.$config.appVersion,
      isConfigReady: false,
    }
  },
  computed: {
    ...mapState(['workspaceId', 'connection', 'sshConfigWarnings']),
    ...mapState(['username']),
    ...mapState('data/connections', { 'connections': 'items' }),
    ...mapState('data/connectionFolders', { connectionFolders: 'items' }),
    ...mapGetters(['isUltimate', 'isCloud']),
    ...mapGetters('licenses', ['isTrial', 'trialLicense']),
    ...mapGetters({
      privacyMode: 'settings/privacyMode'
    }),
    editingDisabled() {
      if (!this.isCloud) {
        return false;
      }
      return !this.config.canWrite;
    },
    communityConnectionTypes() {
      return this.$config.defaults.connectionTypes.filter((ct) => !isUltimateType(ct.value))
    },
    ultimateConnectionTypes() {
      return this.$config.defaults.connectionTypes.filter((ct) => isUltimateType(ct.value)).map((ct) => ({ ...ct, name: `${ct.name}*`}))
    },
    connectionTypes() {
      return this.$config.defaults.connectionTypes
    },
    friendlyConnectionType() {
      return this.$config.defaults.connectionTypes.find((ct) => ct.value === this.config?.connectionType)?.name ?? "Premium"
    },
    shouldUpsell() {
      if (this.isUltimate) return false
      return isUltimateType(this.config.connectionType)
    },
    isNewConnection() {
      return _.isNil(this.config) || _.isNil(this.config.id);
    },
    pageTitle() {
      if (this.isNewConnection) {
        return "New Connection"
      } else {
        return this.config.name
      }
    },
    dialect() {
      return dialectFor(this.config.connectionType)
    },
    determineLabelColor() {
      return this.config.labelColor == "default" ? '' : `connection-label-color-${this.config.labelColor}`
    },
    folder() {
      return this.connectionFolders.find((f) => f.id === this.config.connectionFolderId);
    },
    isPersonal() {
      return this.folder?.personal;
    },
    credentialCategories() {
      return CREDENTIAL_CATEGORIES
    },
    canManageSharing() {
      return this.isCloud && !this.shouldUpsell && (this.isNewConnection || this.config.canManage) && !this.isPersonal
    },
    personalCredentialLabels() {
      if (!this.isCloud) return []
      return personalCategories(this.config).map((c) => c.label)
    },
    hasPersonalCredentials() {
      return this.personalCredentialLabels.length > 0
    },
    credentialNotice() {
      if (!this.isCloud || this.isNewConnection || this.config.canManage) return null
      if (this.hasPersonalCredentials) {
        return `Shared connection. Personal fields: ${this.personalCredentialLabels.join(', ')}`
      }
      return this.editingDisabled ? 'Read only' : null
    },
    rootBindings() {
      return [
        { event: AppEvent.dropzoneDrop, handler: this.maybeLoadSqlite },
      ]
    },
  },
  watch: {
    sshConfigWarnings(warnings) {
      this.notifySshConfigWarnings(warnings)
    },
    workspaceId() {
      this.$util.send('appdb/saved/new').then((conn) => {
        this.config = conn;
      })
    },
    config: {
      deep: true,
      handler() {
        this.connectionError = null
      }
    },
    'config.connectionType'(newConnectionType) {
      if (newConnectionType == null) return
      const connectionFolderId = this.config.connectionFolderId
      this.$util.send('appdb/saved/new', { init: { connectionType: newConnectionType, connectionFolderId }}).then((conn) => {
        // only replace it if it's a blank, unused connection
        if (!this.config.id && !this.config.password && !this.config.username) {
          this.config = conn;
        }
        if (!findClient(newConnectionType)?.supportsSocketPath) {
          this.config.socketPathEnabled = false
        }
      })
    },
    connectionError() {

      if (this.connectionError) {
        const friendlyHelp = FriendlyErrorHelper.getHelpText(this.config.connectionType, this.connectionError)
        this.errorHelp = friendlyHelp?.help
        this.errorLink = friendlyHelp?.link
      } else {
        this.errorHelp = null
        this.errorLink = null
      }
    }
  },
  async mounted() {
    this.registerHandlers(this.rootBindings)
    const components = [
      this.$refs.sidebar.$refs.sidebar,
      this.$refs.content
    ]
    const lastSavedSplitSizes = SmartLocalStorage.getItem("interfaceSplitSizes")
    const splitSizes = lastSavedSplitSizes ? JSON.parse(lastSavedSplitSizes) : [25, 75]

    this.split = Split(components, {
      elementStyle: (_dimension, size) => ({
        'flex-basis': `calc(${size}%)`,
      }),
      sizes: splitSizes,
      gutterize: 8,
      minSize: [25, 75],
      expandToMin: true,
      onDragEnd: () => {
        const splitSizes = this.split.getSizes()
        SmartLocalStorage.addItem("interfaceSplitSizes", splitSizes)
      }
    } as Split.Options)

    try {
      if (!this.$store.getters.workspace) {
        await this.$store.commit('workspace', this.$store.state.localWorkspace)
      }
      const conn = await this.$util.send('appdb/saved/new')
      conn.sshUsername = this.username
      this.config = conn;
    } catch (e) {
      log.error(e)
      this.$noty.error(e.message)
    } finally {
      this.isConfigReady = true;
    }

    await this.$store.dispatch('pinnedConnections/loadPins')
    await this.$store.dispatch('pinnedConnections/reorder')
    await this.$store.dispatch('credentials/load')
  },
  beforeDestroy() {
    if (this.split) {
      this.split.destroy()
    }
    this.unregisterHandlers(this.rootBindings)
  },
  methods: {
    // Surface non-fatal ~/.ssh/config issues (untrusted/invalid config, missing
    // IdentityFile) as a single formatted warning toast.
    notifySshConfigWarnings(warnings) {
      if (!warnings || warnings.length === 0) return
      const escaped = warnings.map((w) => escapeHtml(w))
      const body = escaped.length === 1
        ? `<strong>SSH config</strong><br>${escaped[0]}`
        : `<strong>SSH config warnings</strong><ul class="noty-warning-list">${escaped.map((w) => `<li>${w}</li>`).join('')}</ul>`
      this.$noty.warning(body, { timeout: 8000, allowRawHtml: true })
    },
    async maybeLoadSqlite({ files }) {
      // cast to an array
      if (!files || !files.length) return
      if (!this.config) return;
      // we only load the first
      const file = files[0]
      try {
        const filePath = window.main.getPathForFile(file);
        const conf = await this.$util.send('appdb/saved/parseUrl', { url: filePath });
        this.config = conf;
        this.submit();
      } catch {
        this.$noty.error(`Unable to open '${file.name}'. It is not a valid SQLite file.`);
      }

    },
    async create(options: { connectionFolderId?: number } = {}) {
      const connectionType = await this.$promptConnectionType()
      if (!connectionType) {
        return
      }
      this.config = await this.$util.send('appdb/saved/new', {
        init: {
          connectionType,
          connectionFolderId: options.connectionFolderId,
        }
      })
    },
    /*
      The CoreInterface should ONLY ever receive a `SavedConnection`, not a `UsedConnection`.
      Why? It loads tabs/pins/history based on the `id`, so if we give it the wrong model
      then it loads content from another connection. That's bad.

      The goal of this method is to take a `UsedConnection` and generate a blank `SavedConnection` (no ID), so CoreInterface gets the right thing.
    */
    async configFrom(config) {
      // Hacky way to determine we have a `SavedConnection` already.
      // The form edits a copy, never the sidebar's own object.
      if (_.isUndefined(config.connectionId)) return _.clone(config)

      const init = _.omit(config, ['id', 'connectionId', 'createdAt', 'updatedAt', 'version'])
      const unsaved = await this.$util.send('appdb/saved/new', { init })
      unsaved.id = null
      return unsaved
    },
    async edit(config) {
      this.config = await this.configFrom(config)
      this.errors = null
      this.connectionError = null
    },
    async remove(config) {
      if (!await this.$confirm(`Delete "${config.name}"?`, undefined, { variant: "danger" })) {
        return
      }
      // the form holds a copy of the connection, never the row itself
      if (this.config?.id === config.id && this.config?.workspaceId === config.workspaceId) {
        this.config = await this.$util.send('appdb/saved/new');
      }
      if (config.azureAuthOptions?.authId) {
        await this.$util.send('appdb/cache/remove', { authId: config.azureAuthOptions.authId });
      }
      await this.$store.dispatch('pinnedConnections/remove', config)
      await this.$store.dispatch('data/connections/remove', config)
      this.$noty.success(`${config.name} deleted`)
    },
    async duplicate(config) {
      // Duplicates ES 6 class of the connection, without any reference to the old one.
      const duplicateConfig = await this.$store.dispatch('data/connections/clone', config)
      duplicateConfig.name = 'Copy of ' + duplicateConfig.name

      try {
        const id = await this.$store.dispatch('data/connections/save', duplicateConfig)
        this.$noty.success(`The connection was successfully duplicated!`)
        this.config = this.connections.find((c) => c.id === id) || this.config
      } catch (ex) {
        this.$noty.error(`Could not duplicate Connection: ${ex.message}`)
      }

    },
    async submit() {
      // Ignore re-entrant submits (e.g. a sidebar double-click while a
      // connection attempt is pending) - the Connect button is disabled, but
      // sidebar and quicksearch entry points are not.
      if (this.connecting) {
        return
      }
      if (!this.isUltimate && isUltimateType(this.config.connectionType)) {
        return
      }

      this.beforeConnect()
      this.connectionError = null
      try {
        this.connecting = true
        const { auth, cancelled } = await this.$bks.unlock();
        if (cancelled) return;
        await this.$store.dispatch('connect', { config: this.config, auth })
      } catch (ex) {
        console.log("CONNECTION ERROR", ex)
        this.connectionError = ex
        this.$noty.error("Error establishing a connection")
        log.error(ex)
      } finally {
        this.connecting = false
        this.afterConnect()
      }
    },
    async handleConnect(config) {
      this.config = await this.configFrom(config)
      await this.submit()
    },
    async testConnection() {
      if (!this.isUltimate && isUltimateType(this.config.connectionType)) {
        return
      }

      this.beforeConnect()

      try {
        this.testing = true
        this.connectionError = null
        const connected = await this.$store.dispatch('test', this.config)
        if (!connected) return false
        this.$noty.success("Connection looks good!")
        return true
      } catch (ex) {
        this.connectionError = ex
        this.$noty.error("Error establishing a connection")
      } finally {
        this.testing = false
        this.afterConnect()
      }
    },
    async save() {
      try {
        this.errors = null
        this.connectionError = null
        if (!this.config.name) {
          throw new Error("Name is required")
        }
        // Cloud connections do this at connect
        if (!this.isCloud && this.config.azureAuthOptions?.azureAuthEnabled && !this.config.authId) {
          const cacheId = await this.$util.send('appdb/cache/new');
          this.config.authId = cacheId;
        }

        // Read-only members can only save their own Personal credentials.
        const action = this.editingDisabled ? 'data/connections/saveCredential' : 'data/connections/save'
        const id = await this.$store.dispatch(action, this.config)

        this.$noty.success("Connection Saved")
        // we want to fetch the saved one in case it's changed
        const connection = this.connections.find((c) => c.id === id)
        this.edit(connection)
      } catch (ex) {
        console.error(ex)
        this.errors = [ex.message]
        this.$noty.error("Could not save connection information")
      }
    },
    handleErrorMessage(message) {
      if (message) {
        this.errors = [message]
        this.$noty.error("Could not parse connection URL.")
      } else {
        this.errors = null
      }
    },
    // Before running connect/test method
    beforeConnect() {
      if (
        this.config.connectionType === 'sqlserver' &&
        this.config.azureAuthOptions.azureAuthEnabled &&
        this.config.azureAuthOptions.azureAuthType === AzureAuthType.AccessToken
      ) {
        this.loadingSSOModalOpened = true
      }
    },
    // After running connect/test method, success or fail
    afterConnect() {
      this.loadingSSOModalOpened = false
    },
    loadingSSOCanceled() {
      this.connection.azureCancelAuth();
    },
    toggleCredentialSharing(key) {
      this.$set(this.config, key, this.config[key] === false)
    },
    share() {
      this.trigger(AppEvent.openShareModal, {
        id: this.config.id,
        module: "data/connections",
      });
    },
  },
})
</script>

<style scoped lang="scss">
.connection-heading {
  display: flex;

  h3 {
    flex-grow: 1;
  }

  .share-btn,
  &::v-deep .import-button {
    flex-shrink: 0;
  }
}

.empty-state {
  text-align: center;
  padding-bottom: 1rem;

  .actions {
    display: flex;
    justify-content: center;
    align-items: center;
    gap: 0.5rem;
  }
}

.connection-type-wrapper {
  font-size: var(--form-control-font-size);

  .label {
    padding-inline: 0.2rem;
  }

  .connection-type-btn {
    position: relative;
    margin-top: 0.2rem;
    gap: 0.5rem;
    width: 100%;
    padding-right: 1.75rem;
    justify-content: flex-start;
    align-items: center;
    background: var(--input-bg);
    border: var(--input-border);

    &::v-deep .database-icon {
      line-height: 0;
    }

    /* The same triangle `select` draws */
    &::after {
      content: "";
      position: absolute;
      right: 0.7rem;
      top: 50%;
      transform: translateY(-50%);
      border-left: 4px solid transparent;
      border-right: 4px solid transparent;
      border-top: 4px solid currentColor;
    }
  }
}
</style>
