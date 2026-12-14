<template>
  <config-page id="cli-approval" title="Review Request">
    <div v-if="pendingApproval" :key="pendingApproval.token">
      <p class="approval-summary">
        <strong>{{ pendingApproval.clientName }}</strong>
        requests access to
        <strong>{{ pendingApproval.connectionName }}</strong
        >.
      </p>
      <div class="alert alert-info">
        <i class="material-icons-outlined">info</i>
        <span>
          Access will be revoked automatically when the connection is closed.
        </span>
      </div>

      <control-row class="presets" fieldset direction="column">
        <expandable-control-row description="Reads the metadata and row data.">
          <template #title>Read only</template>
          <template #leading>
            <input
              v-model="preset"
              type="radio"
              name="cli-preset"
              value="read-only"
            />
          </template>
          <access-form
            :value="readOnlyAccess"
            :hide-options="[
              'executeQueryModification',
              'executeQueryAnonBlock',
              'executeQueryUnknown',
              'listSavedQueries',
              'getSavedQuery',
              'createSavedQuery',
              'updateSavedQuery',
              'deleteSavedQuery',
              'openTab',
              'switchTab',
              'listTabs',
              'getTab',
              'openTableTab',
              'openTableStructureTab',
              'openSavedQueryTab',
              'updateTab',
              'runQueryTab',
              'closeTab',
              'getQueryTabResult',
              'selectQueryTabResult',
              'getTableTabData',
              'selectTableTabData',
            ]"
            disabled
            class="hide-permission-dropdowns"
          />
        </expandable-control-row>

        <expandable-control-row
          description="Reads, writes and runs any statement."
        >
          <template #title>
            Full access
            <i v-if="isCommunity" class="material-icons">stars</i>
          </template>
          <template #append v-if="isCommunity && preset === 'full'">
            <upgrade-alert feature-name="Full access" />
          </template>
          <template #leading>
            <input
              v-model="preset"
              type="radio"
              name="cli-preset"
              value="full"
            />
          </template>
          <access-form
            :value="fullAccess"
            disabled
            class="hide-permission-dropdowns"
          />
        </expandable-control-row>

        <expandable-control-row
          description="Granular access control over each option."
        >
          <template #title>
            Custom
            <i v-if="isCommunity" class="material-icons">stars</i>
          </template>
          <template #append v-if="isCommunity && preset === 'custom'">
            <upgrade-alert feature-name="Granular access" />
          </template>
          <template #leading>
            <input
              v-model="preset"
              type="radio"
              name="cli-preset"
              value="custom"
            />
          </template>
          <access-form
            :value="cliCustomAccess"
            :disabled="isCommunity"
            @input="editCustomAccess"
          />
        </expandable-control-row>
      </control-row>
    </div>
    <p v-else class="text-muted">No pending request</p>
    <template v-if="pendingApproval" #footer="footer">
      <div class="approval-actions">
        <button
          type="button"
          class="btn btn-flat"
          @click.prevent="deny(footer)"
        >
          Deny
        </button>
        <button
          type="button"
          class="btn btn-primary"
          :disabled="!canApprove"
          @click.prevent="approve(footer)"
        >
          Approve
        </button>
      </div>
    </template>
  </config-page>
</template>

<script lang="ts">
import Vue from "vue";
import { mapActions, mapGetters, mapState } from "vuex";
import ControlRow from "@/components/common/ControlRow.vue";
import ConfigPage from "@/components/common/modals/config/ConfigPage.vue";
import type { ConfigPageFooter } from "@/components/common/modals/config/ConfigPage.vue";
import ExpandableControlRow from "@/components/common/ExpandableControlRow.vue";
import AccessForm from "@/components/common/modals/config/pages/cli/AccessForm.vue";
import UpgradeAlert from "@/components/upsell/UpgradeAlert.vue";
import type { Access } from "@beekeeperstudio/client";

export default Vue.extend({
  components: {
    ControlRow,
    ConfigPage,
    ExpandableControlRow,
    AccessForm,
    UpgradeAlert,
  },
  data() {
    return {
      preset: "read-only",
    };
  },
  computed: {
    ...mapState("cli", ["pendingApproval"]),
    ...mapGetters("settings", ["cliApprovalPreset", "cliCustomAccess"]),
    ...mapGetters(["isCommunity"]),
    canApprove(): boolean {
      return !this.isCommunity || this.preset === "read-only";
    },
    readOnlyAccess(): Access {
      return {
        listSchemas: "allow",
        listTables: "allow",
        listViews: "allow",
        listMaterializedViews: "allow",
        listRoutines: "allow",
        listTableColumns: "allow",
        getTableKeys: "allow",
        listTableIndexes: "allow",
        listTableTriggers: "allow",
        executeQueryListing: "allow",
        executeQueryInformation: "allow",
        executeQueryModification: "deny",
        executeQueryAnonBlock: "deny",
        executeQueryUnknown: "deny",
        listSavedQueries: "deny",
        getSavedQuery: "deny",
        createSavedQuery: "deny",
        updateSavedQuery: "deny",
        deleteSavedQuery: "deny",
        openTab: "deny",
        switchTab: "deny",
        listTabs: "deny",
        getTab: "deny",
        openTableTab: "deny",
        openTableStructureTab: "deny",
        openSavedQueryTab: "deny",
        updateTab: "deny",
        runQueryTab: "deny",
        closeTab: "deny",
        getQueryTabResult: "deny",
        selectQueryTabResult: "deny",
        getTableTabData: "deny",
        selectTableTabData: "deny",
      };
    },
    fullAccess(): Access {
      return {
        listSchemas: "allow",
        listTables: "allow",
        listViews: "allow",
        listMaterializedViews: "allow",
        listRoutines: "allow",
        listTableColumns: "allow",
        getTableKeys: "allow",
        listTableIndexes: "allow",
        listTableTriggers: "allow",
        executeQueryListing: "allow",
        executeQueryInformation: "allow",
        executeQueryModification: "allow",
        executeQueryAnonBlock: "allow",
        executeQueryUnknown: "allow",
        listSavedQueries: "allow",
        getSavedQuery: "allow",
        createSavedQuery: "allow",
        updateSavedQuery: "allow",
        deleteSavedQuery: "allow",
        openTab: "allow",
        switchTab: "allow",
        listTabs: "allow",
        getTab: "allow",
        openTableTab: "allow",
        openTableStructureTab: "allow",
        openSavedQueryTab: "allow",
        updateTab: "allow",
        runQueryTab: "allow",
        closeTab: "allow",
        getQueryTabResult: "allow",
        selectQueryTabResult: "allow",
        getTableTabData: "allow",
        selectTableTabData: "allow",
      };
    },
    access(): Access {
      if (this.preset === "read-only") {
        return this.readOnlyAccess;
      }
      if (this.preset === "full") {
        return this.fullAccess;
      }
      return this.cliCustomAccess;
    },
  },
  watch: {
    pendingApproval: {
      immediate: true,
      handler() {
        this.preset = this.cliApprovalPreset;
      },
    },
  },
  methods: {
    ...mapActions("cli", ["approvePending", "denyPending"]),
    ...mapActions("settings", { saveSetting: "save" }),
    async editCustomAccess(access: Access) {
      this.preset = "custom";
      await this.saveSetting({ key: "cliCustomAccess", value: access });
    },
    approve(footer: ConfigPageFooter) {
      if (!this.canApprove) {
        return;
      }
      this.approvePending({ access: this.access, preset: this.preset });
      footer.closeOrBack();
    },
    deny(footer: ConfigPageFooter) {
      this.denyPending();
      footer.closeOrBack();
    },
  },
});
</script>

<style lang="scss" scoped>
::v-deep {
  .presets.control-row > .control > * {
    &:first-child {
      margin-bottom: 0.5rem;
    }

    &:not(:first-child, :last-child) {
      margin-block: 0.5rem;
    }

    &:last-child {
      margin-bottom: 0.5rem;
    }
  }

  .access-form {
    margin-left: 2rem;
    margin-right: 0.6rem;
  }

  .hide-permission-dropdowns select {
    display: none;
  }
}

.client-name {
  font-weight: 600;
}

.approval-summary {
  margin: 0 0 0.75rem;
}

.expandable-control-row ::v-deep {
  .control-row.form-group {
    padding-right: 0;
  }

  .expandable-control-row-append .alert {
    margin-left: 2.5rem;
  }
}

.approval-actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
}
</style>
