<template>
  <span
    v-if="stats"
    class="statusbar-item selection-stats"
    v-tooltip="details"
  >
    <i class="material-icons">functions</i>
    <span
      v-for="metric in inline"
      :key="metric.label"
      class="selection-stats-metric"
    >
      <span class="selection-stats-label">{{ metric.label }}</span>
      {{ metric.value }}
    </span>
  </span>
</template>

<script lang="ts">
import Vue, { PropType } from 'vue'
import type { SelectionStats } from '@/common/selectionStats'

interface Metric {
  label: string
  value: string
}

function format(value: number): string {
  return value.toLocaleString(undefined, { maximumFractionDigits: 6 })
}

export default Vue.extend({
  props: {
    /** Stats of the selected cells. Nothing is rendered without them. */
    stats: {
      type: Object as PropType<SelectionStats | null>,
      default: null,
    },
  },
  computed: {
    metrics(): Metric[] {
      if (!this.stats) return []
      const { count, distinct, nulls, numeric } = this.stats
      const result: Metric[] = [
        { label: 'Count', value: format(count) },
        { label: 'Distinct', value: format(distinct) },
      ]
      if (nulls > 0) result.push({ label: 'Nulls', value: format(nulls) })
      if (numeric) {
        result.push(
          { label: 'Sum', value: format(numeric.sum) },
          { label: 'Avg', value: format(numeric.avg) },
          { label: 'Min', value: format(numeric.min) },
          { label: 'Max', value: format(numeric.max) },
        )
      }
      return result
    },
    /** The key metrics: Count, plus Sum and Avg when the selection holds numbers. */
    inline(): Metric[] {
      return this.metrics.filter(({ label }) => ['Count', 'Sum', 'Avg'].includes(label))
    },
    details(): string {
      return this.metrics.map(({ label, value }) => `${label}: ${value}`).join(' · ')
    },
  },
})
</script>

<style lang="scss" scoped>
.selection-stats {
  display: inline-flex;
  align-items: center;
  gap: 0.75rem;
  white-space: nowrap;

  .selection-stats-label {
    opacity: 0.7;
    margin-right: 0.25rem;
  }
}
</style>
