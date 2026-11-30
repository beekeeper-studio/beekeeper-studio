<template>
  <div class="cli-access-form">
    <control-row
      title="Read entities"
      description="Schemas, tables, views, materialized views and routines"
    >
      <x-switch
        :toggled="value.entitiesRead"
        :disabled="disabled"
        @click.prevent="update({ entitiesRead: !value.entitiesRead })"
      />
    </control-row>

    <control-row title="Read table columns">
      <x-switch
        :toggled="value.columnsRead"
        :disabled="disabled"
        @click.prevent="update({ columnsRead: !value.columnsRead })"
      />
    </control-row>

    <control-row title="Read table relations">
      <x-switch
        :toggled="value.relationsRead"
        :disabled="disabled"
        @click.prevent="update({ relationsRead: !value.relationsRead })"
      />
    </control-row>

    <control-row title="Run queries">
      <x-switch
        :toggled="value.queriesRun"
        :disabled="disabled"
        @click.prevent="update({ queriesRun: !value.queriesRun })"
      />
    </control-row>

    <control-row
      fieldset
      direction="column"
      title="Query types"
      :description="readOnlyQueryNote"
    >
      <div class="cli-access-grid">
        <label
          v-for="type in queryTypes"
          :key="type.value"
          class="checkbox-group"
          :title="isBlocked(type.value) ? 'Not available on a read only connection' : null"
        >
          <input
            type="checkbox"
            :checked="hasQueryType(type.value)"
            :disabled="isQueryTypeDisabled(type.value)"
            @change="toggleQueryType(type.value, $event.target.checked)"
          >
          <span>{{ type.label }}</span>
        </label>
      </div>
    </control-row>

    <control-row title="Read saved queries">
      <x-switch
        :toggled="value.savedQueriesRead"
        :disabled="disabled"
        @click.prevent="update({ savedQueriesRead: !value.savedQueriesRead })"
      />
    </control-row>

    <control-row title="Create and edit saved queries">
      <x-switch
        :toggled="value.savedQueriesWrite"
        :disabled="disabled"
        @click.prevent="update({ savedQueriesWrite: !value.savedQueriesWrite })"
      />
    </control-row>

    <control-row title="Open and switch tabs">
      <x-switch
        :toggled="value.openTabs"
        :disabled="disabled"
        @click.prevent="update({ openTabs: !value.openTabs })"
      />
    </control-row>
  </div>
</template>

<script lang="ts">
import Vue, { PropType } from "vue";
import {
  QUERY_PERMISSIONS,
  WRITE_QUERY_PERMISSIONS,
} from "@beekeeperstudio/rpc";
import type { Access, QueryPermission } from "@beekeeperstudio/rpc";
import ControlRow from "@/components/common/ControlRow.vue";

function queryTypeOption(type: QueryPermission) {
  const label = type === "ANYTHING" ? "Allow anything" : type.replace(/_/g, " ");
  return { value: type, label };
}

export default Vue.extend({
  components: { ControlRow },
  props: {
    value: {
      type: Object as PropType<Access>,
      required: true,
    },
    readOnlyMode: Boolean,
    disabled: Boolean,
  },
  data() {
    return {
      queryTypes: QUERY_PERMISSIONS.map(queryTypeOption),
    };
  },
  computed: {
    readOnlyQueryNote(): string {
      if (!this.readOnlyMode) {
        return "";
      }
      return "Read only connection: write statements stay blocked.";
    },
    allowsAnything(): boolean {
      return this.value.queryTypes.includes("ANYTHING");
    },
  },
  methods: {
    isBlocked(type: QueryPermission): boolean {
      return this.readOnlyMode && WRITE_QUERY_PERMISSIONS.includes(type);
    },
    isQueryTypeDisabled(type: QueryPermission): boolean {
      if (this.disabled || !this.value.queriesRun || this.isBlocked(type)) {
        return true;
      }
      return type !== "ANYTHING" && this.allowsAnything;
    },
    hasQueryType(type: QueryPermission): boolean {
      if (this.isBlocked(type)) {
        return false;
      }
      return this.allowsAnything || this.value.queryTypes.includes(type);
    },
    toggleQueryType(type: QueryPermission, checked: boolean) {
      const others = this.value.queryTypes.filter((t) => t !== type);
      this.update({ queryTypes: checked ? [...others, type] : others });
    },
    update(patch: Partial<Access>) {
      this.$emit("input", { ...this.value, ...patch });
    },
  },
});
</script>

<style lang="scss" scoped>
.cli-access-grid {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr;
  gap: 0.25rem 1rem;
  max-height: 16rem;
  overflow-y: auto;
}
</style>
