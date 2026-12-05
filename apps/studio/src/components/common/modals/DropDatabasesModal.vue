<template>
  <base-modal
    name="drop-databases"
    :loading="loading"
    :closable="!loading"
    @submit="drop"
  >
    <template #title> Drop Databases </template>

    <error-alert :error="error" />

    <p>Select the databases you want to drop:</p>

    <div class="database-list">
      <div
        v-for="database in databases"
        :key="database.name"
        class="database-item"
      >
        <label :for="database.id" class="checkbox-group">
          <input
            :id="database.id"
            v-model="database.checked"
            type="checkbox"
            class="form-control"
            :disabled="database.name === currentDatabase"
          />
          <span>
            {{ database.name }}
            <small v-if="database.name === currentDatabase">
              (currently connected)
            </small>
          </span>
        </label>
      </div>
    </div>

    <template #footer="{ close }">
      <button
        class="btn btn-flat"
        type="button"
        :disabled="loading"
        @click.prevent="close"
      >
        Cancel
      </button>

      <button
        class="btn btn-primary btn-danger"
        type="submit"
        :disabled="loading || selectedDatabases.length === 0"
      >
        {{ loading ? "..." : "Drop Databases" }}
      </button>
    </template>
  </base-modal>
</template>

<script lang="ts">
import { AppEvent } from "@/common/AppEvent";
import { IConnection } from "@/common/interfaces/IConnection";
import ErrorAlert from "@/components/common/ErrorAlert.vue";
import BaseModal from "@/components/common/modals/BaseModal.vue";
import {
  getDialectData,
  getDialectDataForConnectionType,
} from "@shared/lib/dialects";
import { dialectFor } from "@shared/lib/dialects/models";
import Vue from "vue";
import { mapState } from "vuex";

interface DatabaseRow {
  name: string;
  id: string;
  checked: boolean;
}
function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export default Vue.extend({
  components: {
    BaseModal,
    ErrorAlert,
  },

  data() {
    return {
      databases: [] as DatabaseRow[],
      loading: false,
      error: null as string | null,
      isBeingDestroyed: false,
      sourceConnection: null as IConnection | null,
      sourceUsedConfig: null as { id?: string | number } | null,
      sourceConnectionType: null,
      sourceConnected: false,
    };
  },

  computed: {
    ...mapState([
      "connection",
      "databaseList",
      "connectionType",
      "usedConfig",
      "connected",
    ]),
    ...mapState({ currentDatabase: "database" }),
    selectedDatabases(): DatabaseRow[] {
      return this.databases.filter(
        (database) =>
          database.checked && database.name !== this.currentDatabase
      );
    },

    rootBindings() {
      return [
        {
          event: AppEvent.openDropDatabasesModal,
          handler: this.open,
        },
      ];
    },
  },

  mounted() {
    this.registerHandlers(this.rootBindings);
  },

  beforeDestroy() {
    this.isBeingDestroyed = true;
    this.unregisterHandlers(this.rootBindings);
  },

  methods: {
    open() {
      this.sourceConnection = this.connection;
      this.sourceUsedConfig = this.usedConfig;
      this.sourceConnectionType = this.connectionType;
      this.sourceConnected = this.connected;
      this.databases = this.databaseRows(
        this.databaseList || [],
        this.currentDatabase,
        this.connectionType
      );
      this.error = null;
      this.$modal.show("drop-databases");
    },

    databaseRows(
      databaseList: string[],
      currentDatabase: string,
      connectionType: string,
      checkedNames: string[] = []
    ): DatabaseRow[] {
      const protectedNames =
        getDialectDataForConnectionType(connectionType)?.systemDatabases || [];
      return (databaseList || [])
        .filter((name) => !protectedNames.includes(String(name).toLowerCase()))
        .map((name, index) => ({
          name,
          id: `drop-db-${index}`,
          checked: name !== currentDatabase && checkedNames.includes(name),
        }));
    },

    async drop() {
      if (this.loading) return;
      const selected = this.selectedDatabases.map((database) => database.name);
      if (!selected.length) return;

      this.loading = true;
      this.error = null;
      const originalConnection = this.sourceConnection;
      const originalUsedConfig = this.sourceUsedConfig;
      const originalUsedConfigId = originalUsedConfig?.id;
      const originalConnectionType = this.sourceConnectionType;
      const originalConnected = this.sourceConnected;
      const originalDialect = originalConnectionType
        ? dialectFor(originalConnectionType)
        : null;
      const supportsDropDatabase =
        originalDialect &&
        getDialectData(originalDialect).supportsDropDatabase === true;
      const isOriginalConnectionActive = () =>
        !this.isBeingDestroyed &&
        this.connection === originalConnection &&
        this.connectionType === originalConnectionType &&
        this.connected === originalConnected &&
        (originalUsedConfig
          ? this.usedConfig === originalUsedConfig &&
            this.usedConfig?.id === originalUsedConfigId
          : this.usedConfig == null);
      const completed: string[] = [];
      const failed: { name: string; message: string }[] = [];
      const skipped: { name: string; reason: string }[] = [];
      let attemptedDrop = false;
      let closeAfterDrop = false;
      let refreshError: unknown = null;

      try {
        if (
          supportsDropDatabase !== true ||
          !originalConnection ||
          !originalConnected ||
          !isOriginalConnectionActive()
        ) {
          throw new Error(
            "Dropping databases is not supported for this connection."
          );
        }
        const confirmed = await this.$confirm(
          `Permanently drop ${selected.length} database${
            selected.length === 1 ? "" : "s"
          }?`,
          undefined,
          {
            confirmLabel: "Drop Databases",
            cancelLabel: "Cancel",
            variant: "danger",
          }
        );
        if (!confirmed) return;

        if (this.isBeingDestroyed) {
          skipped.push(
            ...selected.map((name) => ({
              name,
              reason: "component was closed",
            }))
          );
        } else if (!isOriginalConnectionActive()) {
          skipped.push(
            ...selected.map((name) => ({
              name,
              reason: "connection changed",
            }))
          );
        } else {
          attemptedDrop = true;
          const results = await originalConnection.dropDatabases(selected);
          for (const { name, error } of results) {
            if (error) {
              failed.push({ name, message: error });
            } else {
              completed.push(name);
            }
          }
        }
        closeAfterDrop = !failed.length && !skipped.length;
      } catch (error) {
        failed.push({
          name: "Bulk drop",
          message: getErrorMessage(error),
        });
      } finally {
        if (attemptedDrop && isOriginalConnectionActive()) {
          try {
            const refreshedDatabaseList =
              await originalConnection.listDatabases();
            if (isOriginalConnectionActive()) {
              this.$store.commit("databaseList", refreshedDatabaseList);
              this.databases = this.databaseRows(
                refreshedDatabaseList.filter(
                  (name) => !completed.includes(name)
                ),
                this.currentDatabase,
                this.connectionType,
                failed.map(({ name }) => name)
              );
            }
          } catch (error) {
            refreshError = error;
            if (isOriginalConnectionActive()) {
              this.databases = this.databaseRows(
                this.databases
                  .filter((database) => !completed.includes(database.name))
                  .map((database) => database.name),
                this.currentDatabase,
                this.connectionType,
                failed.map(({ name }) => name)
              );
            }
          }
        }

        if (!this.isBeingDestroyed) {
          this.loading = false;
          if (!isOriginalConnectionActive()) this.databases = [];
        }
      }

      const report = [
        completed.length ? `Completed: ${completed.join(", ")}` : null,
        failed.length
          ? `Failed: ${failed
              .map(({ name, message }) => `${name}: ${message}`)
              .join("; ")}`
          : null,
        skipped.length
          ? `Skipped: ${skipped
              .map(({ name, reason }) => `${name} (${reason})`)
              .join(", ")}`
          : null,
        refreshError
          ? `Database list refresh failed: ${getErrorMessage(refreshError)}`
          : null,
      ]
        .filter(Boolean)
        .join("\n");

      if (completed.length)
        this.$noty.success(
          `Dropped ${completed.length} database${
            completed.length === 1 ? "" : "s"
          }: ${completed.join(", ")}`
        );
      if (failed.length)
        this.$noty.error(
          `Could not drop ${failed.length} item${
            failed.length === 1 ? "" : "s"
          }`
        );
      if (skipped.length || refreshError) this.$noty.warning(report);
      if (!this.isBeingDestroyed) {
        this.error =
          failed.length || skipped.length || refreshError ? report : null;
        if (closeAfterDrop && !refreshError && isOriginalConnectionActive())
          this.$modal.hide("drop-databases");
      }
    },
  },
});
</script>

<style lang="scss" scoped>
.database-list {
  max-height: 50vh;
  overflow-y: auto;
}

.database-item {
  display: flex;
  align-items: center;
  line-height: 1.6;
}

.database-item small {
  color: var(--text-light);
}
</style>
