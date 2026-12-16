<template>
  <base-modal
    :name="modalName"
    :loading="activeId === 'plugins' && loadingPlugins"
    first-focusable="input[name='theme-mode']:checked"
    min-width="50rem"
    max-width="50rem"
    height="46rem"
    @closed="onClosed"
  >
    <template #title>
      <span class="title">Settings</span>
    </template>
    <config ref="config" v-model="activeId">
      <config-page id="themes" title="Themes" icon="palette">
        <themes-config />
      </config-page>
      <config-page id="plugins" title="Plugins" icon="extension" fill-height>
        <plugins-config @loading="loadingPlugins = $event" />
      </config-page>
      <config-page id="cli" title="MCP / CLI" :icon="CliIcon">
        <cli-config />
      </config-page>
    </config>
  </base-modal>
</template>

<script lang="ts">
import Vue from "vue";
import { AppEvent } from "@/common/AppEvent";
import BaseModal from "@/components/common/modals/BaseModal.vue";
import CliIcon from "@/components/common/icons/CliIcon.vue";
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
      CliIcon,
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
    onClosed() {
      this.activeId = "themes";
    },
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
      // Clears the history, so Approve closes the modal instead of going back
      if (this.$refs.config) {
        this.$refs.config.openTab("cli-approval");
      } else {
        this.activeId = "cli-approval";
      }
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
.title {
  padding-left: 0.75rem;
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
