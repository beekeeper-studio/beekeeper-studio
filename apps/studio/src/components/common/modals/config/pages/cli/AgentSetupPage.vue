<template>
  <config-page id="cli-agent-setup" title="Connect Claude Code">
    <p>
      You can connect your CLI agent to your database. Beekeeper Studio keeps your
      database credentials private, and only perform actions you approve. To get started:
    </p>
    <ol class="steps">
      <li v-if="$config.isMac">
        <div class="step-row">
          <span>Install the bks command.</span>
          <button
            v-if="!bksInstalled"
            type="button"
            class="btn btn-flat"
            @click.prevent="installBksCommandOnMac"
          >
            Install bks
          </button>
          <span v-else class="installed">
            <i class="material-icons">check</i>
            Installed
          </span>
        </div>
      </li>
      <li>
        <span>Copy this prompt and paste it into your agent:</span>
        <pre class="prompt" v-text="prompt" />
        <button type="button" class="btn btn-primary" @click.prevent="copy">
          <i class="material-icons">content_copy</i>
          Copy to clipboard
        </button>
      </li>
    </ol>
  </config-page>
</template>

<script lang="ts">
import Vue from "vue";
import ConfigPage from "@/components/common/modals/config/ConfigPage.vue";
import { mapGetters } from "vuex";
import { AppEvent } from "@/common/AppEvent";

export default Vue.extend({
  components: { ConfigPage },
  computed: {
    ...mapGetters("cli", ["bksInstalled"]),
    prompt() {
      return (
        "Use the `bks` command to work with my database through Beekeeper " +
        "Studio. Run `bks --help` to see the commands, then run " +
        "`bks r -n <client-name>` and wait for me to approve it. Pass the token it prints " +
        "with -t to every later command."
      );
    },
  },
  methods: {
    installBksCommandOnMac() {
      window.main.send(AppEvent.menuClick, "installBksCommandOnMac");
    },
    async copy() {
      await this.$native.clipboard.writeText(this.prompt);
    },
  },
});
</script>

<style lang="scss" scoped>
.steps {
  padding-left: 1.5rem;

  li {
    margin-bottom: 1rem;
  }
}

.step-row {
  display: flex;
  align-items: center;
  gap: 1rem;
}

.installed {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  color: var(--text-muted);

  .material-icons {
    font-size: 18px;
  }
}

.prompt {
  white-space: pre-wrap;
  padding: 0.75rem;
  border: 1px solid var(--border-color);
  border-radius: 4px;
  margin-block: 0.5rem;
}
</style>
