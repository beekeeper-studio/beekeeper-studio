<template>
  <div class="cli-access-form">
    <control-row
      title="Read entities"
      description="Names of schemas, tables, views and routines. No row data."
    >
      <x-switch
        :toggled="value.entitiesRead"
        :disabled="disabled"
        @click.prevent="update({ entitiesRead: !value.entitiesRead })"
      />
    </control-row>

    <control-row
      title="Read table columns"
      description="Column names and types. No row data."
    >
      <x-switch
        :toggled="value.columnsRead"
        :disabled="disabled"
        @click.prevent="update({ columnsRead: !value.columnsRead })"
      />
    </control-row>

    <control-row
      title="Read table relations"
      description="Foreign keys between tables"
    >
      <x-switch
        :toggled="value.relationsRead"
        :disabled="disabled"
        @click.prevent="update({ relationsRead: !value.relationsRead })"
      />
    </control-row>

    <control-row
      title="Run queries"
      description="The only way to read or change data in tables"
    >
      <x-switch
        :toggled="value.queriesRun"
        :disabled="disabled"
        @click.prevent="update({ queriesRun: !value.queriesRun })"
      />
    </control-row>

    <control-row
      v-if="value.queriesRun"
      fieldset
      direction="column"
      :description="readOnlyQueryNote"
    >
      <label
        v-for="type in executionTypes"
        :key="type.value"
        class="checkbox-group"
        :title="isBlocked(type.value) ? 'Not available on a read only connection' : null"
      >
        <input
          type="checkbox"
          :checked="hasExecutionType(type.value)"
          :disabled="disabled || isBlocked(type.value)"
          @change="toggleExecutionType(type.value, $event.target.checked)"
        >
        <span>{{ type.label }}</span>
      </label>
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
import { WRITE_EXECUTION_TYPES } from "@beekeeperstudio/rpc";
import type { Access } from "@beekeeperstudio/rpc";
import type { ExecutionType } from "sql-query-identifier";
import ControlRow from "@/components/common/ControlRow.vue";

const EXECUTION_TYPE_OPTIONS: { value: ExecutionType; label: string }[] = [
  { value: "LISTING", label: "Listing (SELECT, SHOW)" },
  { value: "INFORMATION", label: "Information (EXPLAIN, DESCRIBE)" },
  {
    value: "MODIFICATION",
    label: "Modification (INSERT, UPDATE, DELETE, CREATE, ALTER, DROP)",
  },
  { value: "ANON_BLOCK", label: "Anonymous blocks" },
  { value: "UNKNOWN", label: "Unrecognized statements" },
];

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
      executionTypes: EXECUTION_TYPE_OPTIONS,
    };
  },
  computed: {
    readOnlyQueryNote(): string {
      if (!this.readOnlyMode) {
        return "";
      }
      return "Read only connection: write statements stay blocked.";
    },
  },
  methods: {
    isBlocked(type: ExecutionType): boolean {
      return this.readOnlyMode && WRITE_EXECUTION_TYPES.includes(type);
    },
    hasExecutionType(type: ExecutionType): boolean {
      if (this.isBlocked(type)) {
        return false;
      }
      return this.value.executionTypes.includes(type);
    },
    toggleExecutionType(type: ExecutionType, checked: boolean) {
      const others = this.value.executionTypes.filter((t) => t !== type);
      this.update({ executionTypes: checked ? [...others, type] : others });
    },
    update(patch: Partial<Access>) {
      this.$emit("input", { ...this.value, ...patch });
    },
  },
});
</script>
