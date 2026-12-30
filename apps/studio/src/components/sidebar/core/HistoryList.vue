<template>
  <div class="sidebar-history flex-col expand">
    <div class="sidebar-list">
      <nav
        class="list-group"
        ref="wrapper"
      >
        <div class="list-heading row">
          <div class="sub row flex-middle expand">
            <div
              class="expand"
              title="Query execution history for this workspace"
            >
              History
            </div>
            <div class="actions">
              <a @click.prevent="refresh">
                <i
                  title="Refresh Query History"
                  class="material-icons"
                >refresh</i>
              </a>
            </div>
          </div>
        </div>
        <div class="fixed history-filter">
          <div class="filter">
            <div class="filter-wrap">
              <input
                class="filter-input"
                type="text"
                placeholder="Filter"
                v-model="filterQuery"
                data-testid="history-filter"
              >
              <x-buttons class="filter-actions">
                <x-button
                  @click="clearFilter"
                  v-if="filterQuery"
                  data-testid="history-filter-clear"
                >
                  <i class="clear material-icons">cancel</i>
                </x-button>
              </x-buttons>
            </div>
          </div>
        </div>
        <div class="show-all-history-container">
          <div
            class="show-all-history"
            title="By default, only the history executed on the current connection are shown."
          >
            <input
              type="checkbox"
              id="show-all-history-checkbox"
              v-model="showAllHistory"
            >
            <label
              for="show-all-history-checkbox"
              class="show-all-history-text"
            >Show all</label>
          </div>
          <div
            class="select-all-history"
            v-if="filteredHistory.length"
            title="Select every history query currently shown"
          >
            <input
              ref="selectAllCheckbox"
              type="checkbox"
              id="select-all-history-checkbox"
              data-testid="history-select-all"
              :checked="allVisibleSelected"
              @click="toggleSelectAll"
            >
            <label
              for="select-all-history-checkbox"
              class="show-all-history-text"
            >Select all</label>
          </div>
        </div>
        <error-alert
          v-if="error"
          :error="error"
          title="Problem loading history"
        />
        <sidebar-loading v-else-if="loading" />
        <div
          v-else-if="!filteredHistory.length"
          class="empty"
          data-testid="history-empty"
        >
          <template v-if="hasActiveFilter">
            No queries match "{{ filterText }}"
          </template>
          <template v-else>
            No recent queries
          </template>
        </div>
        <div
          v-else
          class="list-body"
        >
          <div
            class="list-item"
            @contextmenu.prevent.stop="openContextMenu($event, item)"
            v-for="item in filteredHistory"
            :key="item.id"
            :data-testid="`history-item-${item.id}`"
          >
            <a
              class="list-item-btn"
              @click.prevent="select(item)"
              @dblclick.prevent="click(item)"
              :title="item.excerpt"
              :class="{selected: item === selected, 'bulk-selection-active': bulkSelectionActive}"
            >
              <input
                @mousedown.stop.prevent
                @click.stop="toggleChecked(item)"
                type="checkbox"
                class="form-control delete-checkbox"
                :class="{ shown: bulkSelectionActive }"
                :checked="isChecked(item)"
                :data-testid="`history-check-${item.id}`"
                :aria-label="`Select history query ${item.id}`"
              >
              <i class="item-icon query material-icons">code</i>
              <div class="list-title flex-col">
                <span class="item-text expand truncate">{{ nicelySized(item.excerpt) }}</span>
                <span class="subtitle"><span>{{ item.numberOfRecords || 0 }} Results</span>, {{ formatTimeAgo(item) }}</span>
              </div>
            </a>
          </div>
        </div>
      </nav>
    </div>
    <div
      class="toolbar btn-group row flex-right"
      v-show="bulkSelectionActive"
      data-testid="history-bulk-toolbar"
    >
      <a
        class="btn btn-flat"
        @click="discardCheckedHistoryQueries"
        data-testid="history-bulk-cancel"
      >Cancel</a>
      <a
        class="btn btn-primary btn-danger"
        :title="removeTitle"
        @click="removeCheckedHistoryQueries"
        data-testid="history-bulk-remove"
      >Remove</a>
    </div>
  </div>
</template>

<script>
import _ from 'lodash'
import TimeAgo from 'javascript-time-ago';
import { mapState } from 'vuex'
import ErrorAlert from '@/components/common/ErrorAlert.vue';
import SidebarLoading from '@/components/common/SidebarLoading.vue'

export default {
  components: { ErrorAlert, SidebarLoading },
  data() {
    return {
      checkedHistoryQueries: [],
      filterQuery: '',
      timeAgo: new TimeAgo('en-US'),
      selected: null,
      showAllHistory: false
    }
  },
  computed: {
    ...mapState(['usedConfig']),
    ...mapState('data/usedQueries', { history: 'items', loading: 'loading', error: 'error' }),
    filterText() {
      return (this.filterQuery || '').trim()
    },
    hasActiveFilter() {
      return this.filterText.length > 0
    },
    removeTitle() {
      const count = this.checkedHistoryQueries.length
      const noun = count === 1 ? 'query' : 'queries'
      return `Remove ${count} history ${noun}`
    },
    bulkSelectionActive() {
      return this.checkedHistoryQueries.length > 0
    },
    currentHistory() {
      if (this.showAllHistory) {
        return this.history
      }
      // an unsaved connection has no id, and so no history of its own
      return this.usedConfig?.id
        ? this.history.filter(item => item.connectionId === this.usedConfig.id)
        : []
    },
    filteredHistory() {
      if (!this.hasActiveFilter) return this.currentHistory
      const query = this.filterText.toLowerCase()
      return this.currentHistory.filter((item) => this.historyQueryText(item).toLowerCase().includes(query))
    },
    allVisibleSelected() {
      return this.filteredHistory.length > 0
        && this.filteredHistory.every((item) => this.isChecked(item))
    },
    someVisibleSelected() {
      return this.checkedHistoryQueries.length > 0 && !this.allVisibleSelected
    }
  },
  watch: {
    filteredHistory(items) {
      this.pruneCheckedHistory(items)
    },
    someVisibleSelected() {
      this.$nextTick(() => this.syncSelectAllIndeterminate())
    }
  },
  mounted() {
    document.addEventListener('mousedown', this.maybeUnselect)
    this.syncSelectAllIndeterminate()
  },
  beforeDestroy() {
    document.removeEventListener('mousedown', this.maybeUnselect)
  },
  updated() {
    this.syncSelectAllIndeterminate()
  },
  methods: {
    // List rows store `excerpt` (the first 250 characters of the SQL). The full
    // `text` column is not selected on the history load, but search it when present.
    historyQueryText(item) {
      return [item.text, item.excerpt].filter((part) => part).join('\n')
    },
    formatTimeAgo(item) {
      const dt = _.isDate(item.updatedAt) ? item.updatedAt : new Date(item.updatedAt * 1000)
      return this.timeAgo.format(dt)
    },
    maybeUnselect(e) {
      if (!this.selected) return
      if (this.$refs.wrapper.contains(e.target)) {
        return
      } else {
        this.selected = null
      }
    },
    openContextMenu(event, item) {
      this.$bks.openMenu({
        event, item,
        options: [
          {
            name: "Remove",
            handler: ({ item }) => this.remove(item)
          }
        ]
      })
    },
    refresh() {
      this.$store.dispatch('data/usedQueries/load')
    },
    click(item) {
      this.$root.$emit("historyClick", item)
    },
    nicelySized(text) {
      if (!text) return ''
      if (text.length >= 128) {
        return `${text.substring(0, 128)}...`
      }
      return text
    },
    select(item) {
      this.selected = item
    },
    clearFilter() {
      this.filterQuery = ''
    },
    isChecked(item) {
      return this.checkedHistoryQueries.some((query) => query.id === item.id)
    },
    toggleChecked(item) {
      if (this.isChecked(item)) {
        this.checkedHistoryQueries = this.checkedHistoryQueries.filter((query) => query.id !== item.id)
      } else {
        this.checkedHistoryQueries = [...this.checkedHistoryQueries, item]
      }
    },
    toggleSelectAll() {
      if (this.allVisibleSelected) {
        this.checkedHistoryQueries = []
      } else {
        this.checkedHistoryQueries = this.filteredHistory.slice()
      }
    },
    pruneCheckedHistory(visibleItems) {
      const visibleIds = new Set(visibleItems.map((item) => item.id))
      const next = this.checkedHistoryQueries.filter((item) => visibleIds.has(item.id))
      if (next.length !== this.checkedHistoryQueries.length) {
        this.checkedHistoryQueries = next
      }
    },
    syncSelectAllIndeterminate() {
      const el = this.$refs.selectAllCheckbox
      if (el) {
        el.indeterminate = this.someVisibleSelected
      }
    },
    async remove(historyQuery) {
      await this.$store.dispatch('data/usedQueries/remove', historyQuery)
      this.checkedHistoryQueries = this.checkedHistoryQueries.filter((query) => query.id !== historyQuery.id)
      if (this.selected && this.selected.id === historyQuery.id) {
        this.selected = null
      }
    },
    async removeCheckedHistoryQueries() {
      const items = this.checkedHistoryQueries.slice()
      if (items.length === 0) return
      if (items.length > 1) {
        const confirmed = await this.$confirm(
          `Delete ${items.length} history queries?`,
          undefined,
          { variant: 'danger' }
        )
        if (!confirmed) return
      }
      for (const item of items) {
        await this.remove(item)
      }
      this.checkedHistoryQueries = []
    },
    discardCheckedHistoryQueries() {
      this.checkedHistoryQueries = []
    }
  },
}
</script>
