<template>
  <config-page id="cli-approval" title="Review Request">
    <div
      v-if="pendingApproval"
      :key="pendingApproval.token"
      :class="{ 'has-upsell': !canApprove }"
    >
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
              'getTableTabData',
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
      <div v-if="!canApprove" class="upsell">
        <upgrade-alert
          v-if="preset === 'custom'"
          feature-name="Access beyond read only"
        />
        <upgrade-alert v-else feature-name="Full access" />
      </div>

      <access-form :value="access" @input="editCustomAccess" />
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
import AccessForm from "@/components/common/modals/config/pages/cli/AccessForm.vue";
import UpgradeAlert from "@/components/upsell/UpgradeAlert.vue";
import type { Access } from "@/cli/protocol";
import globals from "@/common/globals";

export default Vue.extend({
  components: {
    ControlRow,
    ConfigPage,
    AccessForm,
    UpgradeAlert,
  },
  data() {
    return {
      preset: "read-only",
    };
  },
  computed: {
    presetOptions() {
      return [
        { value: "read-only", title: "Read only", description: "Reads the metadata and row data." },
        { value: "schema-only", title: "Schema only", description: "Reads the metadata, and writes SQL in query tabs for the user to run." },
        { value: "full", title: "Full access", description: "Reads, writes and runs any statement." },
        { value: "custom", title: "Custom", description: "Granular access control over each option." },
      ];
    },
    ...mapState("cli", ["pendingApproval"]),
    ...mapGetters("settings", ["cliApprovalPreset", "cliCustomAccess"]),
    ...mapGetters(["isCommunity"]),
    readOnlyAccess(): Access {
      return globals.cli.readOnlyAccess;
    },
    fullAccess(): Access {
      return globals.cli.fullAccess;
    },
    canApprove(): boolean {
      return !this.isCommunity || this.preset === "read-only";
    },
    access(): Access {
      if (this.preset === "read-only") {
        return this.readOnlyAccess;
      }
      if (this.preset === "schema-only") {
        return this.schemaOnlyAccess;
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
.presets {
  margin-bottom: 1rem;
}

.has-upsell {
  --upsell-height: 4rem;
  --access-form-sticky-top: var(--upsell-height);

  .presets {
    margin-bottom: 0.5rem;
  }

  .access-form {
    margin-top: 0;
  }
}

.upsell {
  position: sticky;
  top: 0;
  z-index: 3;
  display: flex;
  align-items: flex-start;
  height: var(--upsell-height);
  background: var(--panel-bg);

  .upgrade-alert {
    flex: 1 1 auto;
    margin-block: 0;
  }
}

.access-form {
  margin-top: 1rem;
}

.client-name {
  font-weight: 600;
}

.approval-summary {
  margin: 0 0 0.75rem;
}

.approval-actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
}
</style>
