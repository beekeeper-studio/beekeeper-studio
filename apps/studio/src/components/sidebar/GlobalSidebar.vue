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
      <span
        class="cli-raw-icon"
        v-html="terminalIcon"
      />
      <span
        v-if="pendingApproval"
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
  import terminalIcon from "@coolicons/svg/line/regular/terminal.svg?raw";

  export default {
    props: ['activeItem'],
    data() {
      return {
        grantsListenerId: null,
        terminalIcon,
      };
    },
    computed: {
      ...mapState("cli", ["pendingApproval", "clients"]),
      ...mapGetters("cli", ["approved"]),
      cliTooltip() {
        const count = this.clients.length;
        let tooltip;
        if (count === 0) {
          tooltip = "No approved clients";
        } else if (count === 1) {
          tooltip = "1 approved client";
        } else {
          tooltip = `${count} approved clients`;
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
    components: { CoreAccountButton },
  }
</script>

<style lang="scss" scoped>
// Extra selectors outweigh .interface-wrap .global-items .nav-item in global.scss
.global-items .nav-item.selectable.approved {
  isolation: isolate;
  color: var(--primary-contrast);

  // 34px square, inset from the 44px button
  &::after {
    content: "";
    position: absolute;
    inset: 5px;
    z-index: -1;
    border-radius: 6px;
    background: var(--primary-solid-bg);
  }
}

// The raw SVG keeps stroke="currentColor", so it follows the text colour
.cli-raw-icon ::v-deep svg {
  width: 24px;
  height: 24px;
}

</style>
