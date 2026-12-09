<template>
  <div class="config-page-content">
    <p>
      Interact with Beekeeper Studio through the CLI to read schemas and run
      queries on the connection that's already open here.
    </p>
    <control-row
      title="Enable CLI"
      description="Let the bks command and AI agents use your open connections."
    >
      <x-switch :toggled="enabled" @click.prevent="enabled = !enabled" />
    </control-row>
    <control-row
      title="Connect Claude Code"
      description="Give your AI agent access to your database without sharing your credentials."
    >
      <button
        type="button"
        class="btn btn-flat"
        @click.prevent="config.open('cli-agent-setup')"
      >
        Set up…
      </button>
    </control-row>
    <div v-if="pendingApproval" class="pending-approval">
      <control-row
        :title="pendingApproval.clientName"
        :description="`Requests access to ${pendingApproval.connectionName}`"
      >
        <button
          type="button"
          class="btn btn-primary"
          @click.prevent="config.open('cli-approval')"
        >
          Review…
        </button>
      </control-row>
    </div>
    <h3>Connected clients</h3>
    <control-row
      v-for="client in clients"
      :key="client.token"
      :title="client.name"
      :description="`Approved ${$bks.timeAgo(client.approvedAt)}`"
    >
      <button
        type="button"
        class="btn btn-flat"
        @click.prevent="revokeClient(client.token)"
      >
        Revoke
      </button>
    </control-row>
    <p v-if="!clients.length && !pendingApproval">
      MCP and CLI connections will show up here.
    </p>
    <agent-setup-page />
    <approval-page />
  </div>
</template>

<script lang="ts">
import Vue from "vue";
import { mapActions, mapState } from "vuex";
import ControlRow from "@/components/common/ControlRow.vue";
import ApprovalPage from "@/components/common/modals/config/pages/cli/ApprovalPage.vue";
import AgentSetupPage from "@/components/common/modals/config/pages/cli/AgentSetupPage.vue";

export default Vue.extend({
  components: {
    ControlRow,
    ApprovalPage,
    AgentSetupPage,
  },
  inject: ["config"],
  computed: {
    ...mapState("cli", ["clients", "pendingApproval"]),
    enabled: {
      get() {
        return !this.$bksConfig.cliSystem.disabled;
      },
      async set(value) {
        await this.$util.send("config/writeUserValue", {
          path: "cliSystem.disabled",
          value: !value,
        });
      },
    },
  },
  methods: {
    ...mapActions("cli", ["revokeClient"]),
  },
});
</script>

<style lang="scss" scoped>
.ai-icon {
  color: var(--primary-text);
}

.pending-approval {
  border-radius: 6px;
  background: var(--primary-bg-a);
}
</style>
