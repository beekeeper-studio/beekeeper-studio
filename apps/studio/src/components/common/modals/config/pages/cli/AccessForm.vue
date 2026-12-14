<template>
  <div class="access-form">
    <div v-for="group in visibleGroups" :key="group.title" class="access-group">
      <div class="access-group-title">
        {{ group.title }}
      </div>
      <control-row
        v-for="option in group.options"
        :key="option.key"
        :title="option.title"
        :description="option.description"
      >
        <permission-select
          :value="value[option.key]"
          :disabled="disabled"
          @input="update({ [option.key]: $event })"
        />
      </control-row>
    </div>
  </div>
</template>

<script lang="ts">
import Vue, { PropType } from "vue";
import _ from "lodash";
import { searchItems } from "@/store/modules/SearchModule";
import {
  QUERY_ACCESS_EXECUTION_TYPES,
  type Access,
} from "@/cli/protocol";
import ControlRow from "@/components/common/ControlRow.vue";
import PermissionSelect from "@/components/common/modals/config/pages/cli/PermissionSelect.vue";

export type AccessOption = keyof Access;

interface AccessGroup {
  title: string;
  options: { key: AccessOption; title: string; description?: string }[];
}

const GROUPS: AccessGroup[] = [
  {
    title: "Schema",
    options: [
      { key: "listSchemas", title: "List schemas" },
      { key: "listTables", title: "List tables", description: "Names of tables." },
      { key: "listViews", title: "List views", description: "Names of views." },
      { key: "listMaterializedViews", title: "List materialized views", description: "Names of materialized views." },
      { key: "listRoutines", title: "List routines", description: "Names of functions and procedures." },
      { key: "listTableColumns", title: "Read columns", description: "Column names and types." },
      { key: "getTableKeys", title: "Read keys", description: "Primary key and foreign keys." },
      { key: "listTableIndexes", title: "Read indexes" },
      { key: "listTableTriggers", title: "Read triggers" },
    ],
  },
  {
    title: "Run custom queries",
    options: [
      { key: "executeQueryListing", title: "Listing", description: "Custom queries that read data, e.g. SELECT" },
      { key: "executeQueryInformation", title: "Information", description: "Custom queries that describe tables or plans, e.g. EXPLAIN (not EXPLAIN ANALYZE)" },
      { key: "executeQueryModification", title: "Modification", description: "Custom queries that change data or schema, e.g. INSERT, DROP" },
      { key: "executeQueryAnonBlock", title: "Anonymous blocks", description: "Custom procedural code, e.g. DO or BEGIN ... END" },
      { key: "executeQueryUnknown", title: "Unknown", description: "Custom queries not covered above." },
    ],
  },
  {
    title: "Saved queries",
    options: [
      { key: "listSavedQueries", title: "List", description: "Titles and excerpts." },
      { key: "getSavedQuery", title: "Read", description: "Full SQL of one saved query." },
      { key: "createSavedQuery", title: "Create" },
      { key: "updateSavedQuery", title: "Edit" },
      { key: "deleteSavedQuery", title: "Delete" },
    ],
  },
  {
    title: "Tabs",
    options: [
      { key: "listTabs", title: "List", description: "Titles and types of the open tabs." },
      { key: "getTab", title: "Read", description: "SQL of a query tab, or filter of a table tab." },
      { key: "openTab", title: "Open query tab" },
      { key: "openTableTab", title: "Open table tab" },
      { key: "openTableStructureTab", title: "Open table structure tab" },
      { key: "openSavedQueryTab", title: "Open saved query tab" },
      { key: "updateTab", title: "Edit query tab" },
      { key: "runQueryTab", title: "Run query tab", description: "Results are not sent to the CLI / MCP. The SQL also needs the Run custom queries permissions." },
      { key: "switchTab", title: "Focus tab" },
      { key: "closeTab", title: "Close" },
    ],
  },
  {
    title: "Query Tab Results",
    options: [
      { key: "getQueryTabResult", title: "Read", description: "The result shown in a query tab, or the cells selected in it." },
      { key: "selectQueryTabResult", title: "Select", description: "Selects cells in a query tab's result, replacing the user's selection." },
    ],
  },
  {
    title: "Table Tab",
    options: [
      { key: "getTableTabData", title: "Read", description: "The rows a table tab shows, or the cells selected in them." },
      { key: "selectTableTabData", title: "Select", description: "Selects cells in a table tab, replacing the user's selection." },
    ],
  },
];

export default Vue.extend({
  components: { ControlRow, PermissionSelect },
  data() {
    return {
      search: "",
    };
  },
  props: {
    value: {
      type: Object as PropType<Access>,
      required: true,
    },
  },
  computed: {
    queryKeys(): string[] {
      return Object.keys(QUERY_ACCESS_EXECUTION_TYPES);
    },
    shownKeys(): AccessOption[] {
      return this.groups.flatMap((group) =>
        group.options.map((option) => option.key),
      );
    },
    shownState(): "all" | "some" | "none" {
      const values = this.shownKeys.map((key) => this.value[key]);
      if (values.every((value) => value === "allow")) {
        return "all";
      }
      return values.some((value) => value === "allow") ? "some" : "none";
    },
    groups(): AccessGroup[] {
      if (!this.search.trim()) {
        return GROUPS;
      }
      const matchedGroups = searchItems(GROUPS, this.search, Infinity);
      const options = GROUPS.flatMap((group) => group.options);
      const matchedOptions = searchItems(options, this.search, Infinity);
      const matchedDescriptions = searchItems(
        options
          .filter((option) => option.description)
          .map((option) => ({ ...option, title: option.description })),
        this.search,
        Infinity,
      );
      const matched = _.uniqBy(
        [...matchedOptions, ...matchedDescriptions],
        "key",
      ).map((option) => {
        const titleMatch = matchedOptions.find(
          (match) => match.key === option.key,
        );
        const descriptionMatch = matchedDescriptions.find(
          (match) => match.key === option.key,
        );
        return {
          ...options.find((o) => o.key === option.key),
          highlight: titleMatch?.highlight,
          descriptionHighlight: descriptionMatch?.highlight,
        };
      });
      const rank = (group: AccessGroup) => {
        const index = matchedGroups.findIndex(
          (match) => match.title === group.title,
        );
        return index === -1 ? matchedGroups.length : index;
      };
      return GROUPS.map((group) => {
        const groupMatch = matchedGroups.find(
          (match) => match.title === group.title,
        );
        return {
          ...group,
          highlight: groupMatch?.highlight,
          options: groupMatch
            ? group.options
            : matched.filter((option) =>
                group.options.some((o) => o.key === option.key),
              ),
        };
      })
        .filter((group) => group.options.length > 0)
        .sort((a, b) => rank(a) - rank(b));
    },
  },
  computed: {
    visibleGroups(): AccessGroup[] {
      return GROUPS.map((group) => ({
        ...group,
        options: group.options.filter(
          (option) => !this.hideOptions.includes(option.key),
        ),
      })).filter((group) => group.options.length > 0);
    },
  },
  methods: {
    toggleShown(allow: boolean) {
      const permission = allow ? "allow" : "deny";
      const patch = this.shownKeys.map((key) => [key, permission]);
      this.update(Object.fromEntries(patch));
    },
    update(patch: Partial<Access>) {
      this.$emit("input", { ...this.value, ...patch });
    },
  },
});
</script>

<style lang="scss" scoped>
.access-group + .access-group {
  margin-top: 0.5rem;
}

.access-group-title {
  padding: 0.4rem 0 0.6rem;
  margin: 0 0 0.25rem 0.5rem;
  color: var(--text-contrast);
  border-bottom: 1px solid var(--border-subtle);
}
</style>
