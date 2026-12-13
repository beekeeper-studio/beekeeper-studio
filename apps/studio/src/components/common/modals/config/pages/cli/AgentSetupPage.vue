<template>
  <config-page id="cli-agent-setup" title="Connect Claude Code">
    <p>
      You can connect your agent to your database. Beekeeper Studio does not
      share your credentials, and only perform actions you approve.
    </p>
    <h3>Claude Code</h3>
    <p>Run this in your terminal to add Beekeeper Studio MCP to Claude Code:</p>
    <text-editor
      class="command"
      :value="command"
      :read-only="true"
      :line-numbers="false"
      line-wrapping
    />
    <p>
      <button type="button" class="btn btn-flat" @click.prevent="copy(command)">
        <i class="material-icons">content_copy</i>
        Copy to clipboard
      </button>
    </p>
    <h3>Claude Desktop</h3>
    <p>To add Beekeeper Studio MCP to Claude Desktop:</p>
    <ol class="steps">
      <li>
        Open Claude Desktop settings (<span class="kbd">{{
          $config.isMac ? "⌘" : "Ctrl"
        }}</span>
        <span class="kbd">,</span>).
      </li>
      <li>In the sidebar, click <strong>Desktop app</strong>.</li>
      <li>Under <strong>Extensions</strong>, click <strong>Manage</strong>.</li>
      <li>Under <strong>Local MCP servers</strong>, click <strong>Edit config</strong>.</li>
      <li>
        Add this to <code>claude_desktop_config.json</code>, then restart Claude
        Desktop:
      </li>
    </ol>
    <text-editor
      class="command"
      language-id="json"
      :value="desktopConfig"
      :read-only="true"
      :line-numbers="false"
    />
    <p>
      <button
        type="button"
        class="btn btn-flat"
        @click.prevent="copy(desktopConfig)"
      >
        <i class="material-icons">content_copy</i>
        Copy to clipboard
      </button>
    </p>
  </config-page>
</template>

<script lang="ts">
import Vue from "vue";
import ConfigPage from "@/components/common/modals/config/ConfigPage.vue";
import TextEditor from "@beekeeperstudio/ui-kit/vue/text-editor";

export default Vue.extend({
  components: { ConfigPage, TextEditor },
  computed: {
    command() {
      if (window.platformInfo.isDevelopment) {
        return `claude mcp add beekeeper-studio-dev -- "${window.platformInfo.bksPath}" --dev mcp`;
      }
      return `claude mcp add beekeeper-studio -- "${window.platformInfo.bksPath}" mcp`;
    },
    desktopConfig() {
      if (window.platformInfo.isDevelopment) {
        return JSON.stringify(
          {
            mcpServers: {
              "beekeeper-studio-dev": {
                command: window.platformInfo.bksPath,
                args: ["--dev", "mcp"],
              },
            },
          },
          null,
          2,
        );
      }
      return JSON.stringify(
        {
          mcpServers: {
            "beekeeper-studio": {
              command: window.platformInfo.bksPath,
              args: ["mcp"],
            },
          },
        },
        null,
        2,
      );
    },
  },
  methods: {
    async copy(text: string) {
      await this.$native.clipboard.writeText(text);
    },
  },
});
</script>

<style lang="scss" scoped>
.steps {
  padding-left: 1.5rem;

  li {
    margin-bottom: 0.25rem;
  }
}

.kbd {
  margin-inline: 0.1rem;
}

.command {
  height: auto;
  border: 1px solid var(--border-color);
  border-radius: 4px;
  margin-inline: 0.5rem;
}
</style>
