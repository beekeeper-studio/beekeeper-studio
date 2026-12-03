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
      description="Give your AI agent access to your database without sharing your credentials."
    >
      <template #title>
        Link an AI agent
        <i class="material-icons ai-icon">auto_awesome</i>
      </template>
      <button
        type="button"
        class="btn btn-flat"
        @click.prevent="config.open('cli-agent-setup')"
      >
        Set up…
      </button>
    </control-row>
    <h3>Clients</h3>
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
    <control-row
      v-for="client in clients"
      :key="client.id"
      :title="client.name"
      :description="`Linked ${$bks.timeAgo(client.approvedAt)}`"
    >
      <button
        type="button"
        class="btn btn-flat"
        @click.prevent="revokeClient(client.id)"
      >
        Revoke
      </button>
    </control-row>
    <p v-if="!clients.length && !pendingApproval" class="text-muted">
      No linked clients.
    </p>
    <config-page id="cli-agent-setup" title="Link an AI Agent">
      <div class="agent-setup">
        <p>
          You can let your agent work with your database that's already open in
          Beekeeper Studio. It never sees your credentials and can only do what
          you approve.
        </p>
        <ol class="agent-steps">
          <li>
            <strong>Copy the prompt</strong> and paste it into your agent.
            <pre class="agent-prompt">{{ agentPrompt }}</pre>
            <button
              type="button"
              class="btn btn-primary"
              @click.prevent="copyAgentPrompt"
            >
              Copy prompt
            </button>
          </li>
          <li>
            <strong>Link the agent.</strong> A notification shows up here when
            your agent asks for access. Review it and choose what the agent may
            do.
          </li>
          <li>
            <strong>Let your agent work.</strong> It can now read schemas and
            run the queries you allowed. Revoke it here at any time.
          </li>
        </ol>
        <a href="https://docs.beekeeperstudio.io/user_guide/cli/">
          Learn more about the CLI
        </a>
      </div>
    </config-page>
    <cli-approval-page />
  </div>
</template>

<script lang="ts">
import Vue from "vue";
import { mapActions, mapState } from "vuex";
import ControlRow from "@/components/common/ControlRow.vue";
import ConfigPage from "@/components/config/ConfigPage.vue";
import CliApprovalPage from "@/components/config/pages/CliApprovalPage.vue";

const AGENT_PROMPT =
  "Use the `bks` command to work with my database through Beekeeper " +
  "Studio. Run `bks --help` to see the commands, then run " +
  "`bks request-approval` and wait for me to approve it.";

export default Vue.extend({
  components: {
    ControlRow,
    ConfigPage,
    CliApprovalPage,
  },
  inject: ["config"],
  data() {
    return {
      agentPrompt: AGENT_PROMPT,
    };
  },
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
        await this.$util.send("cliServer/applyConfig");
      },
    },
  },
  methods: {
    ...mapActions("cli", ["revokeClient"]),
    async copyAgentPrompt() {
      await this.$native.clipboard.writeText(AGENT_PROMPT);
    },
  },
});
</script>

<style lang="scss" scoped>
.ai-icon {
  color: var(--primary-text);
}

.agent-setup {
  padding: 0 0.5rem;

  a {
    text-decoration: underline;
  }
}

.agent-steps {
  padding-left: 1.25rem;

  li {
    margin-bottom: 1rem;
  }
}

.agent-prompt {
  white-space: pre-wrap;
  padding: 0.75rem;
  margin: 0.5rem 0;
  border: 1px solid var(--border-color);
  border-radius: 4px;
}

.pending-approval {
  border-radius: 6px;
  background: var(--primary-bg-a);
}
</style>
