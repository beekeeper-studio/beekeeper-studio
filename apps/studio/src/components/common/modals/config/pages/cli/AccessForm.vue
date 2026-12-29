<template>
  <div class="access-form">
    <div class="access-search">
      <input
        v-model="search"
        type="search"
        class="form-control"
        placeholder="Search permissions"
      />
    </div>
    <div v-if="groups.length" class="access-header">
      <label class="access-group-allow">
        Allow?
        <input
          type="checkbox"
          :checked="shownState === 'all'"
          :indeterminate.prop="shownState === 'some'"
          @change="toggleShown($event.target.checked)"
        />
      </label>
    </div>
    <div v-for="group in groups" :key="group.title" class="access-group">
      <div class="access-group-title">
        <span v-if="group.highlight" v-html="group.highlight" />
        <span v-else>{{ group.title }}</span>
      </div>
      <control-row
        v-for="option in group.options"
        :key="option.key"
        :description="option.description"
      >
        <template #title>
          <span v-if="option.highlight" v-html="option.highlight" />
          <template v-else>
            {{ option.title }}
          </template>
        </template>
        <template v-if="option.descriptionHighlight" #description>
          <span v-html="option.descriptionHighlight" />
        </template>
        <permission-select
          :value="value[option.key]"
          :askable="queryKeys.includes(option.key)"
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
} from "@beekeeperstudio/client";
import ControlRow from "@/components/common/ControlRow.vue";
import PermissionSelect from "@/components/common/modals/config/pages/cli/PermissionSelect.vue";

export type AccessOption = keyof Access;

interface AccessGroup {
  title: string;
  highlight?: string;
  options: {
    key: AccessOption;
    title: string;
    description?: string;
    highlight?: string;
    descriptionHighlight?: string;
  }[];
}

const GROUPS: AccessGroup[] = [
  {
    title: "Schema",
    options: [
      { key: "listSchemas", title: "List schemas" },
      {
        key: "listTables",
        title: "List tables",
        description: "Names of tables.",
      },
      { key: "listViews", title: "List views", description: "Names of views." },
      {
        key: "listMaterializedViews",
        title: "List materialized views",
        description: "Names of materialized views.",
      },
      {
        key: "listRoutines",
        title: "List routines",
        description: "Names of functions and procedures.",
      },
      {
        key: "listTableColumns",
        title: "Read columns",
        description: "Column names and types.",
      },
      {
        key: "getTableKeys",
        title: "Read keys",
        description: "Primary key and foreign keys.",
      },
      { key: "listTableIndexes", title: "Read indexes" },
      { key: "listTableTriggers", title: "Read triggers" },
    ],
  },
  {
    title: "Run custom queries",
    options: [
      {
        key: "executeQueryListing",
        title: "Listing",
        description: "Custom queries that read data, e.g. SELECT",
      },
      {
        key: "executeQueryInformation",
        title: "Explain and describe",
        description:
          "Query plans and table descriptions, e.g. EXPLAIN or DESCRIBE (except EXPLAIN ANALYZE).",
      },
      {
        key: "executeQueryModification",
        title: "Modification",
        description:
          "Custom queries that change data or schema, e.g. INSERT, DROP",
      },
      {
        key: "executeQueryAnonBlock",
        title: "Anonymous blocks",
        description: "Custom procedural code, e.g. DO or BEGIN ... END",
      },
      {
        key: "executeQueryUnknown",
        title: "Unknown",
        description: "Custom queries not covered above.",
      },
    ],
  },
  {
    title: "Saved queries",
    options: [
      {
        key: "listSavedQueries",
        title: "List",
        description: "Titles and excerpts.",
      },
      {
        key: "getSavedQuery",
        title: "Read",
        description: "Full SQL of one saved query.",
      },
      { key: "createSavedQuery", title: "Create" },
      { key: "updateSavedQuery", title: "Edit" },
      { key: "deleteSavedQuery", title: "Delete" },
    ],
  },
  {
    title: "Tabs",
    options: [
      {
        key: "listTabs",
        title: "List",
        description: "Titles and types of the open tabs.",
      },
      {
        key: "getTab",
        title: "Read",
        description: "SQL of a query tab, or filter of a table tab.",
      },
      { key: "openTab", title: "Open query tab" },
      { key: "openTableTab", title: "Open table tab" },
      { key: "openTableStructureTab", title: "Open table structure tab" },
      { key: "openSavedQueryTab", title: "Open saved query tab" },
      { key: "updateTab", title: "Edit query tab" },
      { key: "switchTab", title: "Focus tab" },
      { key: "closeTab", title: "Close" },
    ],
  },
  {
    title: "Query Tab Results",
    options: [
      {
        key: "getQueryTabResult",
        title: "Read",
        description:
          "The result shown in a query tab, or the cells selected in it.",
      },
    ],
  },
  {
    title: "Table Tab",
    options: [
      {
        key: "getTableTabData",
        title: "Read",
        description:
          "The rows a table tab shows, or the cells selected in them.",
      },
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
.access-search {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  height: 2.5rem;
  position: sticky;
  top: var(--access-form-sticky-top, 0px);
  z-index: 2;
  padding-bottom: 0.5rem;
  padding-inline: 0.5rem;
  background: var(--panel-bg);
}

.access-group + .access-group {
  margin-top: 0.5rem;
}

.access-group-title {
  padding: 0.4rem 0 0.6rem;
  margin: 0 0.5rem 0.25rem;
  color: var(--text);
  border-bottom: 1px solid var(--border-subtle);
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  position: sticky;
  top: calc(var(--access-form-sticky-top, 0px) + 2.5rem);
  z-index: 1;
  background: var(--panel-bg);
}

// Takes no space: it overlays the Allow column onto whichever group heading is pinned.
.access-header {
  position: sticky;
  top: calc(var(--access-form-sticky-top, 0px) + 2.5rem);
  z-index: 2;
  height: 0;

  .access-group-allow {
    position: absolute;
    top: 0.4rem;
    right: 0.5rem;
  }
}

.access-group-allow {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  margin: 0;
  font-size: 0.85em;
  white-space: nowrap;
}
</style>
