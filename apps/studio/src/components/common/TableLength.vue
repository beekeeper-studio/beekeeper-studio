<template>
  <a
    class="btn statusbar-item"
    @click.prevent="fetchTotalRecords"
    v-tooltip="hoverTitle"
  >
    <i class="material-icons">tag</i>
    <span v-if="fetchingTotalRecords">loading...</span>
    <span v-else-if="error">error</span>
    <span v-else-if="totalRecords === null">Unknown</span>
    <span v-else>~{{ Number(totalRecords).toLocaleString() }}</span>
  </a>
</template>
<script lang="ts">
import Vue from 'vue'
import { mapActions, mapState } from 'vuex'
import { joinFilters } from "@/common/utils"
import { tableLengthKey, type TableLengthEntry } from '@/store/modules/TableLengthModule'

export default Vue.extend({
  props: ['table', 'filters'],
  data: () => ({
    filteredTotalRecords: null as number | null,
    localFetchedAt: null as number | null,
    fetchingTotalRecords: false,
    requestSeq: 0,
    error: null as Error | null
  }),
  computed: {
    ...mapState(['connection', 'connected', 'database', 'namespace']),
    ...mapState('tableLengths', ['counts']),
    hasActiveFilters(): boolean {
      if (Array.isArray(this.filters)) return this.filters.length > 0
      if (typeof this.filters === 'string') return this.filters.trim().length > 0
      return false
    },
    cachedEntry(): TableLengthEntry | null {
      if (this.hasActiveFilters || !this.table) return null
      const key = tableLengthKey(this.table, this.database, this.namespace)
      if (!key) return null
      return this.counts[key] ?? null
    },
    totalRecords(): number | null {
      if (this.hasActiveFilters) return this.filteredTotalRecords
      return this.cachedEntry ? this.cachedEntry.count : null
    },
    isCached(): boolean {
      if (this.hasActiveFilters || !this.cachedEntry) return false
      return this.localFetchedAt !== this.cachedEntry.fetchedAt
    },
    autoFetchRowCount(): boolean {
      return Boolean(this.$bksConfig?.ui?.tableTable?.autoFetchRowCount)
    },
    tableCacheId(): string {
      return `${this.table?.schema ?? ''}::${this.table?.entityType ?? ''}::${this.table?.name ?? ''}`
    },
    hoverTitle(): string {
      if (this.error) return this.error.message

      if (this.totalRecords === null)
        return 'Click to fetch total record count'

      const countText = Number(this.totalRecords).toLocaleString()
      if (this.isCached) {
        return `Approximately ${countText} Records (cached - click to refresh)`
      }
      return `Approximately ${countText} Records (click to refresh)`
    }
  },
  watch: {
    tableCacheId() {
      this.requestSeq += 1
      this.fetchingTotalRecords = false
      this.filteredTotalRecords = null
      this.localFetchedAt = null
      this.error = null
      this.$nextTick(() => this.maybeAutoFetch())
    },
    filters: {
      deep: true,
      handler() {
        this.filteredTotalRecords = null
        this.error = null
        if (!this.hasActiveFilters) {
          this.$nextTick(() => this.maybeAutoFetch())
        }
      }
    }
  },
  mounted() {
    this.$nextTick(() => this.maybeAutoFetch())
  },
  methods: {
    ...mapActions('tableLengths', { setCachedTableLength: 'setCount' }),
    maybeAutoFetch() {
      if (!this.table || this.hasActiveFilters || !this.autoFetchRowCount) return
      if (this.cachedEntry || this.fetchingTotalRecords) return
      if (!this.connection || !this.connected) return
      this.fetchTotalRecords()
    },
    async fetchTotalRecords() {
      if (!this.table || !this.connection) return
      const requestSeq = ++this.requestSeq

      this.fetchingTotalRecords = true

      try {
        this.error = null
        if (this.hasActiveFilters) {
          let count: number
          if (Array.isArray(this.filters)) {
            const allFilters = []
            for (const filter of this.filters) {
              allFilters.push(await this.connection.getQueryForFilter(filter))
            }
            count = await this.connection.getFilteredDataCount(
              this.table.name,
              this.table.schema,
              joinFilters(allFilters, this.filters)
            )
          } else {
            count = await this.connection.getFilteredDataCount(
              this.table.name,
              this.table.schema,
              this.filters
            )
          }
          if (this.requestSeq === requestSeq && this.hasActiveFilters) {
            this.filteredTotalRecords = Number(count) || 0
          }
        } else {
          const count = await this.connection.getTableLength(this.table.name, this.table.schema)
          if (this.requestSeq !== requestSeq) return
          await this.setCachedTableLength({ table: this.table, count })
          if (this.cachedEntry) {
            this.localFetchedAt = this.cachedEntry.fetchedAt
          }
        }
      } catch (ex) {
        console.error("unable to fetch total records", ex)
        if (this.requestSeq === requestSeq) {
          this.error = ex as Error
        }
      } finally {
        if (this.requestSeq === requestSeq) {
          this.fetchingTotalRecords = false
        }
      }
    }
  }
})
</script>
