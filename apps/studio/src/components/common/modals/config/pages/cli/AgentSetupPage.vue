<template>
  <config-page id="cli-agent-setup" title="Connect Claude Code">
    <p>
      You can connect your CLI agent to your database. Beekeeper Studio keeps your
      database credentials private, and only perform actions you approve.
    </p>
    <p>To get started, add Beekeeper Studio to Claude Code as an MCP server:</p>
    <pre class="command" v-text="command" />
    <p>
      <button type="button" class="btn btn-primary" @click.prevent="copy">
        <i class="material-icons">content_copy</i>
        Copy to clipboard
      </button>
    </p>
  </config-page>
</template>

<script lang="ts">
import Vue from "vue";
import ConfigPage from "@/components/common/modals/config/ConfigPage.vue";

export default Vue.extend({
  components: { ConfigPage },
  computed: {
    command() {
      if (window.platformInfo.isDevelopment) {
        return (
          "claude mcp add beekeeper-studio-dev -- " +
          `"${window.platformInfo.bksPath}" --dev mcp`
        );
      }
      return (
        "claude mcp add beekeeper-studio -- " +
        `"${window.platformInfo.bksPath}" mcp`
      );
    },
  },
  methods: {
    async copy() {
      await this.$native.clipboard.writeText(this.command);
    },
  },
});
</script>

<style lang="scss" scoped>
.command {
  white-space: pre-wrap;
  padding: 0.75rem;
  border: 1px solid var(--border-color);
  border-radius: 4px;
  margin-inline: 0.5rem;
}
</style>
