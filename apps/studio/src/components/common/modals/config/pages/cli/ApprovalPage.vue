<template>
  <config-page id="cli-approval" title="Review Request">
    <div
      v-if="pendingApproval"
      :key="pendingApproval.clientId"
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
              'queriesRun.modification',
              'queriesRun.anonBlock',
              'queriesRun.unknown',
              'savedQueriesRead',
              'savedQueriesWrite',
              'openTabs',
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
            :value="savedCustomAccess"
            :disabled="isCommunity"
            @input="editCustomAccess"
          />
        </expandable-control-row>
      </control-row>
    </div>
    <p v-else class="text-muted">No pending request</p>
    <template v-if="pendingApproval" #footer>
      <div class="approval-actions">
        <button type="button" class="btn btn-flat" @click.prevent="deny">
          Deny
        </button>
        <button
          type="button"
          class="btn btn-primary"
          :disabled="!canApprove"
          @click.prevent="approve"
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
import ExpandableControlRow from "@/components/common/ExpandableControlRow.vue";
import AccessForm from "@/components/common/modals/config/pages/cli/AccessForm.vue";
import UpgradeAlert from "@/components/upsell/UpgradeAlert.vue";
import type { Access } from "@beekeeperstudio/rpc";

export default Vue.extend({
  components: {
    ControlRow,
    ConfigPage,
    ExpandableControlRow,
    AccessForm,
    UpgradeAlert,
  },
  inject: ["config"],
  data() {
    return {
      preset: "read-only",
    };
  },
  computed: {
    ...mapState("cli", ["pendingApproval"]),
    ...mapState("settings", ["settings"]),
    ...mapGetters(["isCommunity"]),
    savedPreset(): string {
      const value = this.settings.cliApprovalPreset?.value;
      return ["read-only", "full", "custom"].includes(value)
        ? value
        : "read-only";
    },
    // A saved custom access may predate options added later, so missing ones fall back to read only.
    savedCustomAccess(): Access {
      try {
        const saved = JSON.parse(this.settings.cliCustomAccess?.value);
        // Saved before permissions were allow/ask/deny instead of booleans.
        if (typeof saved.queriesRun !== "object") {
          return { ...this.readOnlyAccess };
        }
        return { ...this.readOnlyAccess, ...saved };
      } catch {
        return { ...this.readOnlyAccess };
      }
    },
    canApprove(): boolean {
      return !this.isCommunity || this.preset === "read-only";
    },
    readOnlyAccess(): Access {
      return {
        entitiesRead: "allow",
        columnsRead: "allow",
        relationsRead: "allow",
        queriesRun: {
          listing: "allow",
          information: "allow",
          modification: "deny",
          anonBlock: "deny",
          unknown: "deny",
        },
        savedQueriesRead: "deny",
        savedQueriesWrite: "deny",
        openTabs: "deny",
      };
    },
    fullAccess(): Access {
      return {
        entitiesRead: "allow",
        columnsRead: "allow",
        relationsRead: "allow",
        queriesRun: {
          listing: "allow",
          information: "allow",
          modification: "allow",
          anonBlock: "allow",
          unknown: "allow",
        },
        savedQueriesRead: "allow",
        savedQueriesWrite: "allow",
        openTabs: "allow",
      };
    },
    access(): Access {
      if (this.preset === "read-only") {
        return this.readOnlyAccess;
      }
      if (this.preset === "full") {
        return this.fullAccess;
      }
      return this.savedCustomAccess;
    },
  },
  watch: {
    pendingApproval: {
      immediate: true,
      handler() {
        this.preset = this.savedPreset;
      },
    },
  },
  methods: {
    ...mapActions("cli", ["approvePendingApproval", "denyPendingApproval"]),
    ...mapActions("settings", { saveSetting: "save" }),
    async editCustomAccess(access: Access) {
      this.preset = "custom";
      await this.saveSetting({
        key: "cliCustomAccess",
        value: JSON.stringify(access),
      });
    },
    async rememberChoice() {
      await this.$store.dispatch("settings/save", {
        key: "cliApprovalPreset",
        value: this.preset,
      });
    },
    approve() {
      if (!this.canApprove) {
        return;
      }
      this.approvePendingApproval(this.access);
      this.rememberChoice();
      this.config.openTab("cli");
      this.$modal.hide("config-modal");
    },
    deny() {
      this.denyPendingApproval();
      this.config.openTab("cli");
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
