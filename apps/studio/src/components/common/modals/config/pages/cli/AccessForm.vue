<template>
  <div class="access-form">
    <control-row
      v-if="!hideOptions.includes('listSchemas')"
      title="List schemas"
    >
      <permission-select
        :value="value.listSchemas"
        :disabled="disabled"
        @input="update({ listSchemas: $event })"
      />
    </control-row>

    <control-row
      v-if="!hideOptions.includes('listTables')"
      title="List tables"
      description="Names of tables."
    >
      <permission-select
        :value="value.listTables"
        :disabled="disabled"
        @input="update({ listTables: $event })"
      />
    </control-row>

    <control-row
      v-if="!hideOptions.includes('listViews')"
      title="List views"
      description="Names of views."
    >
      <permission-select
        :value="value.listViews"
        :disabled="disabled"
        @input="update({ listViews: $event })"
      />
    </control-row>

    <control-row
      v-if="!hideOptions.includes('listMaterializedViews')"
      title="List materialized views"
      description="Names of materialized views."
    >
      <permission-select
        :value="value.listMaterializedViews"
        :disabled="disabled"
        @input="update({ listMaterializedViews: $event })"
      />
    </control-row>

    <control-row
      v-if="!hideOptions.includes('listRoutines')"
      title="List routines"
      description="Names of functions and procedures."
    >
      <permission-select
        :value="value.listRoutines"
        :disabled="disabled"
        @input="update({ listRoutines: $event })"
      />
    </control-row>

    <control-row
      v-if="!hideOptions.includes('listTableColumns')"
      title="Read columns"
      description="Column names and types."
    >
      <permission-select
        :value="value.listTableColumns"
        :disabled="disabled"
        @input="update({ listTableColumns: $event })"
      />
    </control-row>

    <control-row
      v-if="!hideOptions.includes('getTableKeys')"
      title="Read keys"
      description="Primary key and foreign keys."
    >
      <permission-select
        :value="value.getTableKeys"
        :disabled="disabled"
        @input="update({ getTableKeys: $event })"
      />
    </control-row>

    <control-row
      v-if="!hideOptions.includes('listTableIndexes')"
      title="Read indexes"
    >
      <permission-select
        :value="value.listTableIndexes"
        :disabled="disabled"
        @input="update({ listTableIndexes: $event })"
      />
    </control-row>

    <control-row
      v-if="!hideOptions.includes('listTableTriggers')"
      title="Read triggers"
    >
      <permission-select
        :value="value.listTableTriggers"
        :disabled="disabled"
        @input="update({ listTableTriggers: $event })"
      />
    </control-row>

    <control-row
      v-if="!hideOptions.includes('executeQueryListing')"
      title="Queries: Listing"
      description="Custom queries that read data, e.g. SELECT"
    >
      <permission-select
        :value="value.executeQueryListing"
        :disabled="disabled"
        @input="update({ executeQueryListing: $event })"
      />
    </control-row>

    <control-row
      v-if="!hideOptions.includes('executeQueryInformation')"
      title="Queries: Information"
      description="Custom queries that describe tables or plans, e.g. EXPLAIN (not EXPLAIN ANALYZE)"
    >
      <permission-select
        :value="value.executeQueryInformation"
        :disabled="disabled"
        @input="update({ executeQueryInformation: $event })"
      />
    </control-row>

    <control-row
      v-if="!hideOptions.includes('executeQueryModification')"
      title="Queries: Modification"
      description="Custom queries that change data or schema, e.g. INSERT, DROP"
    >
      <permission-select
        :value="value.executeQueryModification"
        :disabled="disabled"
        @input="update({ executeQueryModification: $event })"
      />
    </control-row>

    <control-row
      v-if="!hideOptions.includes('executeQueryAnonBlock')"
      title="Queries: Anonymous blocks"
      description="Custom procedural code, e.g. DO or BEGIN ... END"
    >
      <permission-select
        :value="value.executeQueryAnonBlock"
        :disabled="disabled"
        @input="update({ executeQueryAnonBlock: $event })"
      />
    </control-row>

    <control-row
      v-if="!hideOptions.includes('executeQueryUnknown')"
      title="Queries: Unknown"
      description="Custom queries not covered above."
    >
      <permission-select
        :value="value.executeQueryUnknown"
        :disabled="disabled"
        @input="update({ executeQueryUnknown: $event })"
      />
    </control-row>

    <control-row
      v-if="!hideOptions.includes('listSavedQueries')"
      title="List saved queries"
      description="Titles and excerpts."
    >
      <permission-select
        :value="value.listSavedQueries"
        :disabled="disabled"
        @input="update({ listSavedQueries: $event })"
      />
    </control-row>

    <control-row
      v-if="!hideOptions.includes('getSavedQuery')"
      title="Read saved queries"
      description="Full SQL of one saved query."
    >
      <permission-select
        :value="value.getSavedQuery"
        :disabled="disabled"
        @input="update({ getSavedQuery: $event })"
      />
    </control-row>

    <control-row
      v-if="!hideOptions.includes('createSavedQuery')"
      title="Create saved queries"
    >
      <permission-select
        :value="value.createSavedQuery"
        :disabled="disabled"
        @input="update({ createSavedQuery: $event })"
      />
    </control-row>

    <control-row
      v-if="!hideOptions.includes('updateSavedQuery')"
      title="Edit saved queries"
    >
      <permission-select
        :value="value.updateSavedQuery"
        :disabled="disabled"
        @input="update({ updateSavedQuery: $event })"
      />
    </control-row>

    <control-row
      v-if="!hideOptions.includes('openTab')"
      title="Open tabs"
    >
      <permission-select
        :value="value.openTab"
        :disabled="disabled"
        @input="update({ openTab: $event })"
      />
    </control-row>

    <control-row
      v-if="!hideOptions.includes('switchTab')"
      title="Switch tabs"
    >
      <permission-select
        :value="value.switchTab"
        :disabled="disabled"
        @input="update({ switchTab: $event })"
      />
    </control-row>
  </div>
</template>

<script lang="ts">
import Vue, { PropType } from "vue";
import type { Access } from "@beekeeperstudio/client";
import ControlRow from "@/components/common/ControlRow.vue";
import PermissionSelect from "@/components/common/modals/config/pages/cli/PermissionSelect.vue";

export type AccessOption = keyof Access;

export default Vue.extend({
  components: { ControlRow, PermissionSelect },
  props: {
    value: {
      type: Object as PropType<Access>,
      required: true,
    },
    disabled: Boolean,
    /** Keys of `value` whose rows are hidden, e.g. "executeQueryModification". */
    hideOptions: {
      type: Array as PropType<AccessOption[]>,
      default: () => [] as AccessOption[],
    },
  },
  methods: {
    update(patch: Partial<Access>) {
      this.$emit("input", { ...this.value, ...patch });
    },
  },
});
</script>
