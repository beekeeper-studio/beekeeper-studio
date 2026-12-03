<template>
  <config-page id="cli-approval" title="Review Request">
    <div v-if="pendingApproval" class="cli-approval-request">
      <p class="cli-approval-summary">
        <strong>{{ pendingApproval.clientName }}</strong>
        requests access to
        <strong>{{ pendingApproval.connectionName }}</strong
        >.
      </p>
      <p>
        Choose what it may do. Access ends when the connection is closed or the
        link is revoked.
      </p>
      <control-row title="Preset" fieldset direction="column">
        <label
          v-for="item in presets"
          :key="item.id"
          class="cli-preset"
          :class="{ selected: preset === item.id }"
        >
          <input
            type="radio"
            name="cli-preset"
            :value="item.id"
            :checked="preset === item.id"
            @change="selectPreset(item.id)"
          />
          <span>
            <span class="cli-preset-label">{{ item.label }}</span>
            <span class="cli-preset-description">{{ item.description }}</span>
          </span>
        </label>
      </control-row>
      <cli-access-form
        :key="pendingApproval.clientId"
        v-model="access"
        :disabled="preset !== 'custom'"
        :read-only-mode="pendingApproval.readOnlyMode"
      />
    </div>
    <p v-else class="text-muted">No pending request</p>
    <template v-if="pendingApproval" #footer>
      <div class="cli-approval-actions">
        <button type="button" class="btn btn-flat" @click.prevent="deny">
          Deny
        </button>
        <button type="button" class="btn btn-primary" @click.prevent="approve">
          Link
        </button>
      </div>
    </template>
  </config-page>
</template>

<script lang="ts">
import Vue from "vue";
import { mapActions, mapState } from "vuex";
import ControlRow from "@/components/common/ControlRow.vue";
import ConfigPage from "@/components/config/ConfigPage.vue";
import CliAccessForm from "@/components/cli/CliAccessForm.vue";
import { EXECUTION_TYPES } from "@beekeeperstudio/rpc";
import type { Access } from "@beekeeperstudio/rpc";

const READ_ONLY_ACCESS: Access = {
  entitiesRead: true,
  columnsRead: true,
  relationsRead: true,
  queriesRun: true,
  executionTypes: ["LISTING", "INFORMATION"],
  savedQueriesRead: false,
  savedQueriesWrite: false,
  openTabs: false,
};

const FULL_ACCESS: Access = {
  entitiesRead: true,
  columnsRead: true,
  relationsRead: true,
  queriesRun: true,
  executionTypes: [...EXECUTION_TYPES],
  savedQueriesRead: true,
  savedQueriesWrite: true,
  openTabs: true,
};

export default Vue.extend({
  components: {
    ControlRow,
    ConfigPage,
    CliAccessForm,
  },
  inject: ["config"],
  data() {
    return {
      preset: "read-only",
      access: { ...READ_ONLY_ACCESS },
      presets: [
        {
          id: "read-only",
          label: "Read only",
          description:
            "Reads the schema and runs SELECT, SHOW, EXPLAIN and DESCRIBE",
        },
        {
          id: "full",
          label: "Full access",
          description:
            "Every option, including statements that change data or schema",
        },
        {
          id: "custom",
          label: "Custom",
          description: "Pick each option below",
        },
      ],
    };
  },
  computed: {
    ...mapState("cli", ["pendingApproval"]),
    ...mapState("settings", ["settings"]),
    savedPreset(): string {
      const value = this.settings.cliApprovalPreset?.value;
      return this.presets.some((p) => p.id === value) ? value : "read-only";
    },
    // A saved custom access may predate options added later, so missing ones fall back to read only.
    savedCustomAccess(): Access {
      try {
        const saved = JSON.parse(this.settings.cliCustomAccess?.value);
        return { ...READ_ONLY_ACCESS, ...saved };
      } catch {
        return { ...READ_ONLY_ACCESS };
      }
    },
  },
  watch: {
    pendingApproval: {
      immediate: true,
      handler() {
        this.selectPreset(this.savedPreset);
      },
    },
  },
  methods: {
    ...mapActions("cli", ["approvePendingApproval", "denyPendingApproval"]),
    selectPreset(id: string) {
      this.preset = id;
      if (id === "read-only") {
        this.access = { ...READ_ONLY_ACCESS };
      } else if (id === "full") {
        this.access = { ...FULL_ACCESS };
      } else {
        this.access = this.savedCustomAccess;
      }
    },
    async rememberChoice() {
      await this.$store.dispatch("settings/save", {
        key: "cliApprovalPreset",
        value: this.preset,
      });
      if (this.preset === "custom") {
        await this.$store.dispatch("settings/save", {
          key: "cliCustomAccess",
          value: JSON.stringify(this.access),
        });
      }
    },
    approve() {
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
.cli-approval-request {
  padding: 0 0.5rem 1rem;

  .client-name {
    font-weight: 600;
  }
}

.cli-approval-summary {
  margin: 0 0 0.75rem;
}

.cli-preset {
  display: flex;
  align-items: flex-start;
  gap: 0.75rem;
  padding: 0.6rem 0.75rem;
  border: 1px solid var(--border-color);
  border-radius: 6px;
  cursor: pointer;

  &.selected {
    border-color: var(--theme-primary);
    background: var(--primary-bg-a);
  }

  input {
    margin-top: 0.2rem;
  }
}

.cli-preset-label {
  display: block;
  font-weight: 600;
}

.cli-preset-description {
  display: block;
  color: var(--text-muted);
}

.cli-approval-actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
}
</style>
