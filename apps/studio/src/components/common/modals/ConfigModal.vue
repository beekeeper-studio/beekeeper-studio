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
          <svg
            class="cli-svg-icon"
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            fill="currentColor"
          >
            <path d="M2 7C2 5.343 3.343 4 5 4H19C20.657 4 22 5.343 22 7V17C22 18.657 20.657 20 19 20H5C3.343 20 2 18.657 2 17ZM7.707 8.293C7.317 7.902 6.683 7.902 6.293 8.293C5.902 8.683 5.902 9.317 6.293 9.707L8.586 12L6.293 14.293C5.902 14.683 5.902 15.317 6.293 15.707C6.683 16.098 7.317 16.098 7.707 15.707L10.707 12.707C11.098 12.317 11.098 11.683 10.707 11.293ZM13 14C12.448 14 12 14.448 12 15C12 15.552 12.448 16 13 16H17C17.552 16 18 15.552 18 15C18 14.448 17.552 14 17 14Z" />
          </svg>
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
import Config from "@/components/common/config/Config.vue";
import ConfigPage from "@/components/common/config/ConfigPage.vue";
import ThemesConfig from "./ThemesConfig.vue";
import PluginsConfig from "./PluginsConfig.vue";
import CliConfig from "./CliConfig.vue";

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
    };
  },
  computed: {
    rootBindings() {
      return [
        { event: AppEvent.openAppearanceModal, handler: this.openAppearance },
        { event: AppEvent.openPluginManager, handler: this.openPlugins },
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
