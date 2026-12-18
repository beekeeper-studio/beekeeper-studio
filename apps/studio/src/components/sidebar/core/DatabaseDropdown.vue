<template>
  <div class="fixed">
    <div
      class="btn btn-flat data-select-wrap"
      :class="{ 'disabled-db-dropdown': isRefreshing }"
    >
      <p
        v-if="!supportsMultipleDatabases"
        class="sqlite-db-name"
        :title="selectedDatabase"
      >
        {{ selectedDatabase }}
      </p>
      <v-select
        v-else
        :title="'Database: ' + selectedDatabase"
        v-model="selectedDatabase"
        :options="availableDatabases"
        :components="{ OpenIndicator }"
        placeholder="Select a database..."
        class="dropdown-search"
      />
      <div class="db-actions">
        <button
          class="db-menu-trigger"
          type="button"
          @click.prevent="openDatabaseMenu($event)"
          title="Database actions"
          aria-label="Database actions"
        >
          <i
            class="material-icons"
            :class="{ 'refreshing-db-icon': isRefreshing }"
            >{{ isRefreshing ? "sync" : "more_horiz" }}</i
          >
        </button>
      </div>
    </div>
    <portal to="modals">
      <modal
        class="vue-dialog beekeeper-modal save-add-database"
        name="config-add-database"
        height="auto"
        :scrollable="true"
      >
        <!-- TODO: Make sure one of the elements in this modal is focused so that the keyboard trap works -->
        <div
          v-if="this.connectionType === 'oracle'"
          class="dialog-content"
          v-kbd-trap="true"
        >
          <p>
            Oracle has a lot of
            <a
              class="external-link"
              href="https://docs.oracle.com/cd/B19306_01/server.102/b14231/create.htm#i1008760"
            >
              configuration requirements to create a new database
            </a>
            which makes it difficult for Beekeeper to do automatically.
          </p>

          <p>
            Beekeeper can generate you some boilerplate code to get you started
            if you like.
          </p>
          <div class="vue-dialog-buttons">
            <button
              class="btn btn-flat"
              type="button"
              @click.prevent="$modal.hide('config-add-database')"
            >
              Cancel
            </button>
            <button
              class="btn btn-primary"
              type="button"
              @click.prevent="createDatabaseSQL"
            >
              Generate Create Database Boilerplate
            </button>
          </div>
        </div>
        <div v-else class="dialog-content" v-kbd-trap="true">
          <add-database-form
            @databaseCreated="databaseCreated"
            @cancel="$modal.hide('config-add-database')"
          />
        </div>
      </modal>
    </portal>
  </div>
</template>

<script type="text/javascript">
import { AppEvent } from "@/common/AppEvent";
import AddDatabaseForm from "@/components/connection/AddDatabaseForm.vue";
import _ from "lodash";
import vSelect from "vue-select";
import { mapActions, mapGetters, mapState } from "vuex";

export default {
  props: [],
  data() {
    return {
      selectedDatabase: null,
      isRefreshing: false,
      OpenIndicator: {
        render: (createElement) =>
          createElement(
            "i",
            { class: { "material-icons": true } },
            "arrow_drop_down"
          ),
      },
    };
  },
  components: {
    vSelect,
    AddDatabaseForm,
  },
  methods: {
    ...mapActions({ updateDatabaseList: "updateDatabaseList" }),
    async refreshDatabases() {
      if (this.isRefreshing) {
        return;
      }
      this.isRefreshing = true;
      try {
        await this.updateDatabaseList();
      } finally {
        this.isRefreshing = false;
      }
    },
    openDatabaseMenu(clickEvent) {
      this.$bks.openMenu({
        id: "database-dropdown-menu",
        item: this.selectedDatabase,
        options: this.databaseMenuOptions,
        event: clickEvent,
      });
    },
    async databaseCreated(db) {
      this.$modal.hide("config-add-database");
      if (this.dialect.disabledFeatures?.multipleDatabases) {
        const fileLocation = this.selectedDatabase.split("/");
        fileLocation.pop();
        const url =
          this.connectionType === "sqlite"
            ? `${fileLocation.join("/")}/${db}.db`
            : `${fileLocation.join("/")}/${db}`;
        return window.main.send(AppEvent.menuClick, "newWindow", { url });
      }
      await this.refreshDatabases();
      this.selectedDatabase = db;
    },
    createDatabaseSQL() {
      this.$root.$emit(AppEvent.newTab, this.connection.createDatabaseSQL());
      this.$modal.hide("config-add-database");
    },
  },
  async mounted() {
    this.selectedDatabase = this.currentDatabase;
  },
  computed: {
    supportsMultipleDatabases() {
      return !this.dialectData.disabledFeatures?.multipleDatabases;
    },
    supportsAddDatabase() {
      return !this.dialectData.disabledFeatures?.addDatabase;
    },
    supportsDropDatabase() {
      return !this.dialectData.disabledFeatures?.dropDatabase;
    },
    databaseMenuOptions() {
      const readOnly = this.usedConfig?.readOnlyMode;
      const options = [];

      if (!readOnly && this.supportsAddDatabase) {
        options.push({
          name: "Add Database",
          slug: "add-database",
          handler: () => this.$modal.show("config-add-database"),
        });
      }

      options.push({
        name: "Refresh Databases",
        slug: "refresh-databases",
        handler: () => this.refreshDatabases(),
      });

      if (
        !readOnly &&
        this.supportsDropDatabase &&
        this.availableDatabases.length
      ) {
        options.push({
          name: "Drop Databases",
          slug: "drop-databases",
          handler: () => this.trigger(AppEvent.openDropDatabasesModal),
        });
      }

      return options;
    },
    availableDatabases() {
      return _.without(this.dbs, this.selectedDatabase);
    },
    ...mapGetters(["dialect", "dialectData"]),
    ...mapState({
      currentDatabase: "database",
      dbs: "databaseList",
      connectionType: "connectionType",
      usedConfig: "usedConfig",
    }),
  },
  watch: {
    currentDatabase(newValue) {
      if (this.selectedDatabase !== newValue) {
        this.selectedDatabase = newValue;
      }
    },
    selectedDatabase() {
      // mongodb doesn't actually create the db until a collection has been added
      if (
        this.selectedDatabase != this.currentDatabase &&
        (this.dbs.includes(this.selectedDatabase) ||
          this.connectionType === "mongodb")
      ) {
        this.$emit("databaseSelected", this.selectedDatabase);
      }
    },
  },
};
</script>

<style lang="scss" scoped>
.db-menu-trigger {
  background: transparent;
  border: none;
  box-shadow: none;
  color: var(--btn-fg);
  cursor: pointer;
  padding: 0.25rem;
  display: flex;
  align-items: center;
  justify-content: center;

  &:hover {
    color: var(--btn-fg-hover);
  }

  &:focus {
    outline: none;
  }
}
.data-select-wrap {
  position: relative;

  .db-actions {
    position: absolute;
    right: 0;
    display: flex;
    align-items: center;
    padding-right: 0.25rem;
  }

  .dropdown-search {
    width: 100%;
    padding-right: 2rem;
  }
}

.disabled-db-dropdown {
  pointer-events: none;

  .refreshing-db-icon {
    animation: spin 1s linear infinite;
  }

  @keyframes spin {
    0% {
      transform: rotate(0deg);
    }
    100% {
      transform: rotate(360deg);
    }
  }
}

.sqlite-db-name {
  width: 100%;
  box-sizing: border-box;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding-left: 0.75rem;
  padding-right: 3rem;
}

.external-link {
  text-decoration: underline;
  & :hover {
    text-decoration: none;
  }
}

.refresh {
  color: var(--btn-fg);

  &:hover,
  &:focus {
    color: var(--btn-fg-hover);
  }
}
</style>
