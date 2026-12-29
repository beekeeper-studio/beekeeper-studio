<template>
  <div class="expandable-control-row">
    <div class="expandable-control-row-header">
      <div class="expandable-control-row-main">
        <label class="expandable-control-row-label">
          <slot name="leading" />
          <span class="expandable-control-row-info">
            <span :id="titleId" class="expandable-control-row-title">
              <slot name="title">{{ title }}</slot>
            </span>
            <span v-if="description" class="expandable-control-row-description">
              {{ description }}
            </span>
          </span>
        </label>
        <div v-if="$slots.control" class="expandable-control-row-control">
          <slot name="control" />
        </div>
        <button
          type="button"
          class="btn btn-icon expandable-control-row-toggle"
          :class="{ expanded }"
          :title="expanded ? 'Hide details' : 'Show details'"
          :aria-expanded="expanded ? 'true' : 'false'"
          :aria-controls="bodyId"
          @click.prevent="expanded = !expanded"
        >
          <i class="material-icons">keyboard_arrow_down</i>
        </button>
      </div>
      <div v-if="$scopedSlots.append" class="expandable-control-row-append">
        <slot name="append" />
      </div>
    </div>
    <div
      v-if="expanded"
      :id="bodyId"
      class="expandable-control-row-body"
      role="region"
      :aria-labelledby="titleId"
    >
      <slot />
    </div>
  </div>
</template>

<script lang="ts">
import Vue from "vue";
import _ from "lodash";

export default Vue.extend({
  name: "ExpandableControlRow",
  props: {
    title: {
      type: String,
      default: null,
    },
    description: {
      type: String,
      default: null,
    },
  },
  data() {
    return {
      expanded: false,
    };
  },
  computed: {
    rowId(): string {
      return _.uniqueId("expandable-control-row-");
    },
    titleId(): string {
      return `${this.rowId}-title`;
    },
    bodyId(): string {
      return `${this.rowId}-body`;
    },
  },
});
</script>

<style lang="scss" scoped>
.expandable-control-row {
  border: 1px solid var(--border-subtle);
  border-radius: 6px;
  padding-inline: 0.5rem;

  ::v-deep {
    .control-row.form-group {
      padding-right: 0;
    }

    .expandable-control-row-append .alert {
      margin-left: 2.5rem;
    }
  }
}

.expandable-control-row-main {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.expandable-control-row-label {
  flex: 1;
  display: flex;
  align-items: flex-start;
  gap: 0.75rem;
  padding-block: 0.5rem;
  margin: 0;

  ::v-deep input[type="radio"],
  ::v-deep input[type="checkbox"] {
    margin-top: 0.2rem;
  }

  &:has(input) {
    cursor: pointer;
  }
}

.expandable-control-row-info {
  display: flex;
  flex-direction: column;
}

.expandable-control-row-append {
  padding-bottom: 0.5rem;
}

.expandable-control-row-title {
  font-size: 1rem;
  color: var(--text-contrast);

  ::v-deep .material-icons,
  ::v-deep .material-icons-outlined {
    font-size: 1.1em;
    vertical-align: middle;
  }
}

.expandable-control-row-description {
  color: var(--text-muted);
  font-size: 0.85rem;
}

.expandable-control-row-control {
  flex: 0 0 auto;
}

.expandable-control-row-toggle {
  margin-right: 0.25rem;

  .material-icons {
    transition: transform 0.15s ease-in-out;
  }

  &.expanded .material-icons {
    transform: rotate(180deg);
  }
}
</style>
