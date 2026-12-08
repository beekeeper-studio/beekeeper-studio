<template>
  <base-modal
    :name="modalName"
    :loading="activeId === 'plugins' && loadingPlugins"
    first-focusable="input[name='theme-mode']:checked"
    min-width="50rem"
    max-width="50rem"
    height="46rem"
  >
    <config v-model="activeId">
      <config-page id="themes" title="Themes" icon="palette">
        <themes-config />
      </config-page>
      <config-page id="plugins" title="Plugins" icon="extension" fill-height>
        <plugins-config @loading="loadingPlugins = $event" />
      </config-page>
      <template #tab-icon-cli>
        <span class="cli-tab-icon">
          <span
            class="cli-raw-icon"
            v-html="terminalIcon"
          />
        </span>
      </template>
      <config-page id="cli" title="CLI" icon="settings_remote">
        <cli-config />
      </config-page>
    </config>
  </base-modal>
</template>

<script lang="ts">
import Vue from "vue";
import { AppEvent } from "@/common/AppEvent";
import BaseModal from "@/components/common/modals/BaseModal.vue";
import terminalIcon from "@coolicons/svg/fill/regular/terminal.svg?raw";
import Config from "@/components/common/modals/config/Config.vue";
import ConfigPage from "@/components/common/modals/config/ConfigPage.vue";
import ThemesConfig from "@/components/common/modals/config/pages/ThemesConfig.vue";
import PluginsConfig from "@/components/common/modals/config/pages/PluginsConfig.vue";
import CliConfig from "@/components/common/modals/config/pages/CliConfig.vue";

export default Vue.extend({
  components: {
    BaseModal,
    Config,
    ConfigPage,
    ThemesConfig,
    PluginsConfig,
    CliConfig,
  },
  data() {
    return {
      modalName: "config-modal",
      activeId: "themes",
      loadingPlugins: false,
      terminalIcon,
    };
  },
  computed: {
    rootBindings() {
      return [
        { event: AppEvent.openAppearanceModal, handler: this.openAppearance },
        { event: AppEvent.openPluginManager, handler: this.openPlugins },
        { event: AppEvent.openConfig, handler: this.openConfig },
        { event: AppEvent.openCliConfig, handler: this.openCli },
        { event: AppEvent.openCliApproval, handler: this.openCliApproval },
        { event: AppEvent.openCliAgentSetup, handler: this.openCliAgentSetup },
      ];
    },
  },
  mounted() {
    if (this.$plugin.failedToInitialize) {
      this.$noty.error("Failed to initialize plugin manager.");
    }
    this.registerHandlers(this.rootBindings);
  },
  beforeDestroy() {
    this.unregisterHandlers(this.rootBindings);
  },
  methods: {
    openAppearance() {
      this.activeId = "themes";
      this.$modal.show(this.modalName);
    },
    openPlugins() {
      this.activeId = "plugins";
      this.$modal.show(this.modalName);
    },
    openConfig() {
      this.$modal.show(this.modalName);
    },
    openCli() {
      this.activeId = "cli";
      this.$modal.show(this.modalName);
    },
    openCliApproval() {
      this.activeId = "cli-approval";
      this.$modal.show(this.modalName);
    },
    openCliAgentSetup() {
      this.activeId = "cli-agent-setup";
      this.$modal.show(this.modalName);
    },
  },
});
</script>

<style lang="scss" scoped>
// Same box as the other tab icons in Config.vue
.cli-tab-icon {
  display: inline-flex;
  justify-content: center;
  width: 1.25rem;
  font-size: 1.1rem;

  .cli-svg-icon {
    width: 1.1rem;
    height: 1.1rem;
  }

  .cli-raw-icon {
    display: flex;
  }

  .cli-raw-icon ::v-deep svg {
    width: 1.1rem;
    height: 1.1rem;
  }
}

.config ::v-deep {
  .config-content > :first-child {
    margin-top: 0;
  }

  hr {
    margin-inline: 0.5rem;
  }

  .form-group {
    padding: 0.5rem;
    border-radius: 6px;
  }
}
</style>
