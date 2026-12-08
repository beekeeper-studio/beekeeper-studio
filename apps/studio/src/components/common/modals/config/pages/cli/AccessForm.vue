<template>
  <div class="access-form">
    <control-row
      v-if="!hideOptions.includes('entitiesRead')"
      title="Read entity names"
      description="Names of schemas, tables, views and routines."
    >
      <permission-select
        :value="value.entitiesRead"
        :disabled="disabled"
        @input="update({ entitiesRead: $event })"
      />
    </control-row>

    <control-row
      v-if="!hideOptions.includes('columnsRead')"
      title="Read columns"
      description="Column names and types."
    >
      <permission-select
        :value="value.columnsRead"
        :disabled="disabled"
        @input="update({ columnsRead: $event })"
      />
    </control-row>

    <control-row
      v-if="!hideOptions.includes('relationsRead')"
      title="Read table relations"
      description="Foreign keys between tables"
    >
      <permission-select
        :value="value.relationsRead"
        :disabled="disabled"
        @input="update({ relationsRead: $event })"
      />
    </control-row>

    <control-row
      v-if="!hideOptions.includes('listingQueriesRun')"
      title="Queries: Listing"
      description="Custom queries that read data, e.g. SELECT"
    >
      <permission-select
        :value="value.listingQueriesRun"
        :disabled="disabled"
        @input="update({ listingQueriesRun: $event })"
      />
    </control-row>

    <control-row
      v-if="!hideOptions.includes('informationQueriesRun')"
      title="Queries: Information"
      description="Custom queries that describe tables or plans, e.g. EXPLAIN (not EXPLAIN ANALYZE)"
    >
      <permission-select
        :value="value.informationQueriesRun"
        :disabled="disabled"
        @input="update({ informationQueriesRun: $event })"
      />
    </control-row>

    <control-row
      v-if="!hideOptions.includes('modificationQueriesRun')"
      title="Queries: Modification"
      description="Custom queries that change data or schema, e.g. INSERT, DROP"
    >
      <permission-select
        :value="value.modificationQueriesRun"
        :disabled="disabled"
        @input="update({ modificationQueriesRun: $event })"
      />
    </control-row>

    <control-row
      v-if="!hideOptions.includes('anonBlockQueriesRun')"
      title="Queries: Anonymous blocks"
      description="Custom procedural code, e.g. DO or BEGIN ... END"
    >
      <permission-select
        :value="value.anonBlockQueriesRun"
        :disabled="disabled"
        @input="update({ anonBlockQueriesRun: $event })"
      />
    </control-row>

    <control-row
      v-if="!hideOptions.includes('unknownQueriesRun')"
      title="Queries: Unknown"
      description="Custom queries not covered above."
    >
      <permission-select
        :value="value.unknownQueriesRun"
        :disabled="disabled"
        @input="update({ unknownQueriesRun: $event })"
      />
    </control-row>

    <control-row
      v-if="!hideOptions.includes('savedQueriesRead')"
      title="Read saved queries"
    >
      <permission-select
        :value="value.savedQueriesRead"
        :disabled="disabled"
        @input="update({ savedQueriesRead: $event })"
      />
    </control-row>

    <control-row
      v-if="!hideOptions.includes('savedQueriesWrite')"
      title="Create and edit saved queries"
    >
      <permission-select
        :value="value.savedQueriesWrite"
        :disabled="disabled"
        @input="update({ savedQueriesWrite: $event })"
      />
    </control-row>

    <control-row
      v-if="!hideOptions.includes('openTabs')"
      title="Open and switch tabs"
    >
      <permission-select
        :value="value.openTabs"
        :disabled="disabled"
        @input="update({ openTabs: $event })"
      />
    </control-row>
  </div>
</template>

<script lang="ts">
import Vue, { PropType } from "vue";
import type { Access } from "@beekeeperstudio/rpc";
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
    /** Keys of `value` whose rows are hidden, e.g. "modificationQueriesRun". */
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
