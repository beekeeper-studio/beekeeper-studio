<template>
  <div class="global-items">
    <a
      href=""
      @click.prevent="$emit('select', 'tables')"
      class="nav-item selectable"
      :class="{ active: activeItem === 'tables'}"
      title="Database"
    >
      <span class="bk-database" />
    </a>
    <a
      href=""
      @click.prevent="$emit('select', 'queries')"
      class="nav-item selectable"
      :class="{ active: activeItem === 'queries'}"
      title="Saved Queries"
    >
      <span class="material-icons">code</span>
    </a>
    <a
      href=""
      @click.prevent="$emit('select', 'history')"
      class="nav-item selectable"
      :class="{ active: activeItem === 'history'}"
      title="Run History"
    >
      <span class="material-icons">history</span>
    </a>
    <span class="expand" />
    <x-button
      class="nav-item selectable"
      :class="{ approved }"
      v-tooltip="cliTooltip"
      @click="openCliConfig"
    >
      <cli-icon />
      <div
        v-if="runningCount"
        class="badge badge-primary badge-info cli-running-badge"
      >
        {{ runningCount }}
      </div>
      <span
        v-else-if="pendingApproval"
        class="cli-pending-badge"
      />
    </x-button>
    <core-account-button v-if="$store.state.workspaceId > 0" />
  </div>
</template>

<script>
  import { mapActions, mapGetters, mapState } from "vuex";
  import { AppEvent } from "@/common/AppEvent";
  import CoreAccountButton from './core/CoreAccountButton.vue'
  import CliIcon from "@/components/common/icons/CliIcon.vue";

  export default {
    props: ['activeItem'],
    data() {
      return {
        grantsListenerId: null,
      };
    },
    computed: {
      ...mapState("cli", ["pendingApproval", "clients"]),
      ...mapGetters("cli", ["approved", "runningCount"]),
      cliTooltip() {
        const count = this.clients.length;
        let tooltip;
        if (count === 0) {
          tooltip = "No connected MCP / CLI";
        } else {
          tooltip = `${count} connected MCP / CLI`;
        }
        return tooltip;
      },
    },
    mounted() {
      this.loadClients();
      this.grantsListenerId = this.$util.addListener(
        "cli/grantsChanged",
        this.loadClients
      );
    },
    beforeDestroy() {
      this.$util.removeListener(this.grantsListenerId);
    },
    methods: {
      ...mapActions("cli", ["loadClients"]),
      openCliConfig() {
        this.trigger(AppEvent.openCliConfig);
      },
    },
    components: { CoreAccountButton, CliIcon },
  }
</script>

<style lang="scss" scoped>
.global-items .nav-item.selectable.approved {
  isolation: isolate;
  color: var(--primary-contrast);

  &::after {
    content: "";
    position: absolute;
    inset: 5px;
    z-index: -1;
    border-radius: 6px;
    background: var(--primary-solid-bg);
  }
}

::v-deep .cli-icon svg {
  width: 24px;
  height: 24px;
}
</style>
