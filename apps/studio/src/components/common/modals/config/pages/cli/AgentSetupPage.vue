<template>
  <config-page id="cli-agent-setup" title="Connect Claude Code">
    <p>
      You can connect your CLI agent to your database. Beekeeper Studio keeps your
      database credentials private, and only perform actions you approve.
    </p>
    <p>To get started, copy this prompt and paste it into your agent:</p>
    <pre class="prompt" v-text="prompt" />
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
    prompt() {
      const bks = window.platformInfo.isDevelopment
        ? `"${window.platformInfo.bksPath}" --dev`
        : `"${window.platformInfo.bksPath}"`;
      return (
        `Use \`${bks}\` to work with my database through Beekeeper ` +
        `Studio. Run \`${bks} --help\` to see the commands, then run ` +
        `\`${bks} r -n <client-name>\` and wait for me to approve it. ` +
        "Pass the token it prints with -t to every later command."
      );
    },
  },
  methods: {
    async copy() {
      await this.$native.clipboard.writeText(this.prompt);
    },
  },
});
</script>

<style lang="scss" scoped>
.prompt {
  white-space: pre-wrap;
  padding: 0.75rem;
  border: 1px solid var(--border-color);
  border-radius: 4px;
  margin-inline: 0.5rem;
}
</style>
