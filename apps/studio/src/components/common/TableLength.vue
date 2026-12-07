<template>
  <a
    class="btn statusbar-item"
    @click.prevent="fetchTotalRecords"
    v-tooltip="hoverTitle"
  >
    <i class="material-icons">tag</i>
    <span v-if="isFetching">loading...</span>
    <span v-else-if="error">error</span>
    <span v-else-if="totalRecords === null">Unknown</span>
    <span v-else>~{{ Number(totalRecords).toLocaleString() }}</span>
  </a>
</template>
<script lang="ts">
import Vue from 'vue'
import { mapActions, mapMutations, mapState } from 'vuex'
import { joinFilters } from "@/common/utils"
import { tableLengthKey, type TableLengthEntry } from '@/store/modules/TableLengthModule'

export default Vue.extend({
  props: ['table', 'filters'],
  data: () => ({
    filteredTotalRecords: null as number | null,
    localFetchedAt: null as number | null,
    fetchingTotalRecords: false,
    hadActiveFilters: false,
    requestSeq: 0,
    error: null as Error | null
  }),
  computed: {
    ...mapState(['connection', 'connected', 'database', 'namespace']),
    ...mapState('tableLengths', ['counts', 'fetching']),
    hasActiveFilters(): boolean {
      if (Array.isArray(this.filters)) return this.filters.length > 0
      if (typeof this.filters === 'string') return this.filters.trim().length > 0
      return false
    },
    cacheKey(): string | null {
      return tableLengthKey(this.table, this.database, this.namespace)
    },
    cachedEntry(): TableLengthEntry | null {
      if (this.hasActiveFilters || !this.cacheKey) return null
      return this.counts[this.cacheKey] ?? null
    },
    isKeyFetching(): boolean {
      if (this.hasActiveFilters || !this.cacheKey) return false
      return (this.fetching[this.cacheKey] ?? 0) > 0
    },
    isFetching(): boolean {
      return this.fetchingTotalRecords || this.isKeyFetching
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
    cacheKey() {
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
        const wasFiltered = this.hadActiveFilters
        this.hadActiveFilters = this.hasActiveFilters
        if (!wasFiltered && !this.hasActiveFilters) return
        this.requestSeq += 1
        this.fetchingTotalRecords = false
        this.filteredTotalRecords = null
        this.error = null
        if (!this.hasActiveFilters) {
          this.$nextTick(() => this.maybeAutoFetch())
        }
      }
    }
  },
  created() {
    this.hadActiveFilters = this.hasActiveFilters
  },
  mounted() {
    this.$nextTick(() => this.maybeAutoFetch())
  },
  methods: {
    ...mapActions('tableLengths', { setCachedTableLength: 'setCount' }),
    ...mapMutations('tableLengths', {
      startTableLengthFetch: 'startFetch',
      endTableLengthFetch: 'endFetch',
    }),
    maybeAutoFetch() {
      if (!this.table || this.hasActiveFilters || !this.autoFetchRowCount) return
      if (this.cachedEntry || this.isFetching) return
      if (!this.connection || !this.connected) return
      this.fetchTotalRecords()
    },
    async fetchTotalRecords() {
      if (!this.table || !this.connection) return
      if (!this.hasActiveFilters && !this.cacheKey) return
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
          const fetchKey = this.cacheKey!
          const targetTable = this.table
          this.startTableLengthFetch(fetchKey)
          try {
            const count = await this.connection.getTableLength(targetTable.name, targetTable.schema)
            if (this.requestSeq !== requestSeq || this.cacheKey !== fetchKey) return
            await this.setCachedTableLength({ table: targetTable, count })
            if (this.cachedEntry) {
              this.localFetchedAt = this.cachedEntry.fetchedAt
            }
          } finally {
            this.endTableLengthFetch(fetchKey)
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
