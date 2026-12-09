<template>
  <div
    class="quicksearch"
    v-hotkey="keymap"
  >
    <div class="quicksearch-bg" />
    <div
      class="quicksearch-wrap"
      ref="menu"
    >
      <div class="form-group">
        <input
          type="text"
          ref="searchBox"
          placeholder="Quick Search"
          v-model="searchTerm"
        >
        <span
          class="clear"
          @click.prevent="searchTerm = null"
        ><i class="material-icons">cancel</i></span>
      </div>
      <p
        class="hint column-index-status"
        v-if="columnIndexStatusText"
      >
        {{ columnIndexStatusText }}
      </p>
      <ul
        class="results no-results"
        v-if="!results.length && searchTerm"
      >
        <x-progressbar v-if="searching" />
        <li>No Results</li>
      </ul>
      <ul
        class="results"
        v-if="!results.length && !searchTerm && historyResults.length"
      >
        <x-progressbar v-if="searching" />
        <li
          class="result-item"
          v-for="(blob, idx) in historyResults"
          :key="idx"
          :class="{selected: idx === selectedItem}"
          @click.prevent="handleHistoryClick($event, blob)"
        >
          <table-icon
            v-if="blob.tabType === 'table' || blob.tabDetails?.tabType === 'table'"
            :table="blob"
          />
          <i
            class="material-icons item-icon query"
            v-else-if="blob.tabType === 'table-properties' || blob.tabDetails?.tabType === 'table-properties'"
          >construction</i>
          <i
            class="material-icons item-icon connection"
            v-else-if="blob.tabType === 'connection' || blob.tabDetails?.tabType === 'connection'"
          >power</i>
          <i
            class="material-icons item-icon database"
            v-else-if="blob.tabType === 'database' || blob.tabDetails?.tabType === 'database'"
          >storage</i>
          <i
            class="material-icons item-icon plugin"
            v-else-if="blob.tabType.startsWith('plugin-')"
          >{{ snapshotsById[blob.generatedPluginId]?.manifest.icon || 'code' }}</i>
          <i
            class="material-icons item-icon database"
            v-else
          >code</i>
          <span class="truncate" v-html="highlightHistory(blob)" />
        </li>
      </ul>
      <div
        class="results empty"
        v-if="!results.length && !searchTerm"
      >
        <p>{{ supportsColumns ? 'Type a table, column or query name' : 'Type a table or query name' }}</p>
        <div class="shortcut-item">
          <div>Open </div>
          <div class="shortcut">
            <span>Enter</span>
          </div>
        </div>
        <div class="shortcut-item">
          <div>Alt Open</div>
          <div class="shortcut">
            <span v-if="this.$config.isMac">Cmd</span>
            <span v-if="!this.$config.isMac">Ctrl</span>
            <span>Enter</span>
          </div>
          <span class="hint">(tables only)</span>
        </div>
        <div class="shortcut-item">
          <div>Open In Background</div>
          <div class="shortcut">
            <!-- <span v-if="this.$config.isMac">Cmd</span>
            <span v-if="!this.$config.isMac">Ctrl</span> -->
            <span>Right Arrow</span>
          </div>
          <span class="hint">(tables only)</span>
        </div>
        <div class="shortcut-item">
          <div>Alt In Background</div>
          <div class="shortcut">
            <span v-if="this.$config.isMac">Cmd</span>
            <span v-if="!this.$config.isMac">Ctrl</span>
            <span>Right Arrow</span>
          </div>
          <span class="hint">(tables only)</span>
        </div>
      </div>
      <ul
        class="results"
        v-if="results && results.length"
      >
        <template v-for="(blob, idx) in results">
          <li
            class="group-header"
            v-if="isFirstColumn(idx)"
            :key="`columns-header-${idx}`"
          >
            Columns
          </li>
          <li
            class="result-item"
            :key="idx"
            :class="{selected: idx === selectedItem}"
            @click.prevent="handleClick($event, blob)"
          >
            <table-icon
              v-if="blob.type === 'table'"
              :table="blob.item"
            />
            <i
              class="material-icons item-icon query"
              v-if="blob.type === 'query'"
            >code</i>
            <i
              class="material-icons item-icon connection"
              v-if="blob.type === 'connection'"
            >power</i>
            <i
              class="material-icons item-icon database"
              v-if="blob.type === 'database'"
            >storage</i>
            <i
              class="material-icons item-icon column"
              v-if="blob.type === 'column'"
            >view_column</i>
            <span v-html="blob.highlight" />
            <span
              class="hint column-parent"
              v-if="blob.type === 'column'"
            >{{ columnParent(blob.item) }} · {{ blob.item.dataType }}</span>
          </li>
        </template>
      </ul>
    </div>
  </div>
</template>

<script lang="ts">
import _ from 'lodash'
import Vue from 'vue'
import { mapActions, mapGetters, mapState } from 'vuex'
import { AppEvent } from '@/common/AppEvent'
import TableIcon from '@/components/common/TableIcon.vue'
import { escapeHtml } from '@shared/lib/tabulator'
import { isUltimateType } from '@/common/interfaces/IConnection'
import { searchItems, searchPrepared } from '@/store/modules/SearchModule'
import { supportsColumnSearch } from '@/lib/db/columnSearch'

const RESULT_LIMIT = 20

export default Vue.extend({
  components: { TableIcon },
  mounted() {
    document.addEventListener('mousedown', this.maybeHide)
    this.$store.dispatch('columnIndex/ensureLoaded')
    this.$nextTick(() => {
      this.$refs.searchBox.focus()
      this.getTabHistory()
    })
  },
  beforeDestroy() {
    document.removeEventListener('mousedown', this.maybeHide)
  },
  data() {
    return {
      active: false,
      searchTerm: null,
      results: [],
      selectedItem: 0,
      historyResults: []
    }
  },
  watch: {
    selectedItem() {
      if (this.selectedItem < 0) {
        this.selectedItem = Math.max(0, this.results.length - 1)
      } else if (this.results.length && this.selectedItem >= this.results.length) {
        this.selectedItem = 0
      }
      // results can be taller than the window (entities + columns)
      this.$nextTick(() => {
        this.$refs.menu?.querySelector('.result-item.selected')?.scrollIntoView({ block: 'nearest' })
      })
    },
    searchTermAndDatabase() {
      if (this.searchTerm) {
        const columns = this.columnIndex ? searchPrepared(this.columnIndex, this.searchTerm, RESULT_LIMIT) : []
        this.results = [...searchItems(this.database, this.searchTerm, RESULT_LIMIT), ...columns]

        if (this.selectedItem >= this.results.length) this.selectedItem = this.results.length - 1
      } else {
        this.results = []
        this.selectedItem = 0
      }
    },
    searchTerm() {
      this.search(this.searchTerm)
    },
    columnIndexStatus(status) {
      // invalidated while open (schema refresh): load it again
      if (status === 'idle') this.$store.dispatch('columnIndex/ensureLoaded')
    },
  },
  computed: {
    ...mapState(['usedConfig']),
    ...mapGetters({ database: 'search/database', isUltimate: 'isUltimate' }),
    ...mapState(['tables']),
    ...mapState('search', ['searching']),
    ...mapState('tabs', { 'tabs': 'tabs' }),
    ...mapGetters("plugins/snapshots", ['snapshotsById']),
    ...mapState('columnIndex', { columnIndexStatus: 'status', columnIndex: 'index' }),
    searchTermAndDatabase() {
      return [this.searchTerm, this.database, this.columnIndex];
    },
    supportsColumns() {
      return supportsColumnSearch(this.$store.state.connectionType)
    },
    columnIndexStatusText() {
      if (this.columnIndexStatus === 'loading') return 'Indexing columns…'
      if (this.columnIndexStatus === 'error') return 'Column search unavailable'
      return null
    },
    elements() {
      if (this.$refs.menu) {
        return Array.from(this.$refs.menu.getElementsByTagName("*"))
      } else {
        return []
      }
    },
    keymap() {
      return this.$vHotkeyKeymap({
        'quickSearch.focusSearch': this.openSearch,
        'quickSearch.close': this.closeSearch,
        'quickSearch.selectUp': this.selectUp,
        'quickSearch.selectDown': this.selectDown,
        'quickSearch.open': this.enter,
        'quickSearch.altOpen': this.metaEnter,
        'quickSearch.openInBackground': this.persistentSearchEnter,
        'quickSearch.altOpenInBackground': this.persistentSearchMetaEnter,
      })
    }
  },
  methods: {
    ...mapActions({
      search: _.debounce((dispatch, term) => dispatch('search/search', term), 300),
    }),
    async getTabHistory() {
      const results = await Vue.prototype.$util.send('appdb/tabhistory/get', { workspaceId: this.usedConfig.workspaceId, connectionId: this.usedConfig.id });
      this.historyResults = results
    },
    highlightHistory(blob) {
      const dangerous = blob.title
      let historyText = [escapeHtml(dangerous || 'unknown item')]

      if (blob.deletedAt) {
        historyText.push('recently closed')
      }

      return historyText.join(' - ')
    },
    openSearch() {
      this.$nextTick(() => {
        this.$refs.searchBox.focus()
      })
    },
    closeSearch() {
      this.$emit('close')
    },
    selectUp(e: Event) {
      e.stopPropagation()
      this.selectedItem = this.selectedItem - 1
    },
    selectDown(e) {
      e.stopPropagation()
      this.selectedItem = this.selectedItem + 1
    },
    isFirstColumn(idx: number) {
      return this.results[idx]?.type === 'column' && this.results[idx - 1]?.type !== 'column'
    },
    columnParent(column) {
      return `${column.schemaName}.${column.tableName}`
    },
    /** The column's table or view as a table result, or null with an error shown. */
    columnTableResult(result) {
      const { schemaName, tableName } = result.item
      const table = this.tables.find((t) =>
        t.name === tableName && (t.schema || this.$store.state.database) === schemaName
      )
      if (!table) {
        this.$noty.error(`Table not found: ${schemaName}.${tableName}`)
        return null
      }
      return { ...result, type: 'table', item: table }
    },
    async submit(result, persistSearch = false) {
      if(!result?.item) return
      if (result.type === 'column') {
        const tableResult = this.columnTableResult(result)
        return tableResult && this.submit(tableResult, persistSearch)
      }
      switch (result.type) {
        case 'table':
          this.$root.$emit(AppEvent.loadTable, {table: result.item})
          break;
        case 'query':
          this.$root.$emit('favoriteClick', result.item)
          break;
        case 'connection':
          if (!this.isUltimate && isUltimateType(result.item.connectionType)) {
            this.$noty.error('Cannot switch to Ultimate only connection.')
            return
          }

          try {
            await this.$store.dispatch('disconnect')
            const { auth, cancelled } = await this.$bks.unlock();
            if (cancelled) return;
            await this.$store.dispatch('connect', { config: result.item, auth })
          } catch (ex) {
            this.$noty.error(`Error establishing a connection: ${ex?.message ?? ex}`)
            console.error(ex)
          }
          break;
        case 'database':
          this.$store.dispatch('changeDatabase', result.item)
          break;
        default:
          break;
      }
      if (!persistSearch) this.closeSearch()
    },
    submitAlt(result, persistSearch = false) {
      if(!result?.item) return
      if (result.type === 'column') {
        const tableResult = this.columnTableResult(result)
        return tableResult && this.submitAlt(tableResult, persistSearch)
      }

      if (result.type === 'table') {
        this.$root.$emit(AppEvent.openTableProperties, { table: result.item })
      } else {
        return this.submit(result)
      }
      if (!persistSearch) this.closeSearch()
    },
    async handleHistoryClick(_event: MouseEvent, result: any) {
      this.closeSearch()
      if (result.deletedAt) {
        result.deletedAt = null
        await this.$store.dispatch('tabs/add', { item: result } )
      }

      return await this.$store.dispatch('tabs/setActive', result)
    },
    handleClick(event: MouseEvent, result: any) {
      if (event.ctrlKey) {
        this.submitAlt(result)
      } else {
        this.submit(result)
      }
    },
    enter() {
      let result = this.results[this.selectedItem]
      if (!this.results.length && !this.searchTerm && this.historyResults.length) {
        result = this.historyResults[this.selectedItem]
        this.handleHistoryClick(_, result)
      } else {
        this.submit(result)
      }
    },
    metaEnter() {
      let result = this.results[this.selectedItem]
      if (!this.results.length && !this.searchTerm && this.historyResults.length) {
        result = this.historyResults[this.selectedItem]
        this.handleHistoryClick(_, result)
      } else {
        this.submitAlt(result)
      }
    },
    persistentSearchEnter(){
      const cursorPosition = this.$refs.searchBox.selectionStart
      if (this.searchTerm.length === cursorPosition){
        const result = this.results[this.selectedItem]
        this.submit(result, true)
      }
    },
    persistentSearchMetaEnter(){
      const cursorPosition = this.$refs.searchBox.selectionStart
      if (this.searchTerm.length === cursorPosition){
        const result = this.results[this.selectedItem]
        this.submitAlt(result, true)
      }
    },
    maybeHide(event: MouseEvent) {
      const target = event.target
      if (!this.elements.includes(target)) {
        this.closeSearch()
      }
    }

  }
})
</script>

<style scoped lang="scss">
.results {
  position: relative;
  max-height: 70vh;
  overflow-y: auto;

  x-progressbar {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
  }

  .group-header {
    color: var(--text-muted);
    font-size: 0.85em;
    text-transform: uppercase;
    cursor: default;
  }

  .column-parent {
    margin-left: auto;
    padding-left: 1rem;
    color: var(--text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
}

.column-index-status {
  margin: 0;
  padding: 0 1rem 0.5rem;
  color: var(--text-muted);
  font-size: 0.85em;
}
</style>
