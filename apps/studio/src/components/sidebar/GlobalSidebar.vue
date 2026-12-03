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
      ref="cliButton"
      class="nav-item selectable"
      :class="{ approved }"
      v-tooltip="cliTooltip"
      @click="openCliConfig"
    >
      <svg
        class="cli-svg-icon"
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d="M3 7C3 5.89543 3.89543 5 5 5H19C20.10457 5 21 5.89543 21 7V17C21 18.10457 20.10457 19 19 19H5C3.89543 19 3 18.10457 3 17ZM7 9L10 12L7 15M13 15H17" />
      </svg>
      <span
        v-if="pendingApproval"
        class="cli-pending-badge"
      />
    </x-button>
    <x-popover
      ref="spotlight"
      class="cli-spotlight"
    >
      <main>
        <button
          type="button"
          class="cli-spotlight-close"
          title="Close"
          @click="spotlightDismissed = true"
        >
          <i class="material-icons">close</i>
        </button>
        <div class="cli-spotlight-body">
          <template v-if="pendingApproval">
            {{ pendingApproval.clientName }} requests access
          </template>
        </div>
        <div class="cli-spotlight-actions">
          <button class="btn btn-flat" @click="spotlightConfigure">
            Configure...
          </button>
          <button class="btn btn-primary" @click="spotlightReview">
            Review
          </button>
        </div>
      </main>
    </x-popover>
    <core-account-button v-if="$store.state.workspaceId > 0" />
  </div>
</template>

<script>
  import { mapActions, mapGetters, mapState } from "vuex";
  import { AppEvent } from "@/common/AppEvent";
  import CoreAccountButton from './core/CoreAccountButton.vue'

  // The arrow lives in x-popover's shadow DOM, so the popover's box-shadow
  // misses it. drop-shadow has no spread, so a spread-only ring uses it as blur.
  function boxShadowToDropShadow(boxShadow) {
    const layers = boxShadow.split(/,(?![^(]*\))/);
    return layers.map(toDropShadow).join(" ");
  }

  function toDropShadow(layer) {
    const color = layer.match(/rgba?\([^)]*\)|#[0-9a-f]+/i)[0];
    const lengths = layer.replace(color, "").trim().split(/\s+/);
    const blur = lengths[2] === "0px" ? lengths[3] : lengths[2];
    return `drop-shadow(${lengths[0]} ${lengths[1]} ${blur} ${color})`;
  }
  export default {
    props: ['activeItem'],
    data() {
      return {
        grantsListenerId: null,
        spotlightDismissed: false,
      };
    },
    computed: {
      ...mapState("cli", ["pendingApproval", "clients"]),
      ...mapGetters("cli", ["approved"]),
      cliTooltip() {
        const count = this.clients.length;
        let tooltip;
        if (count === 0) {
          tooltip = "No linked clients";
        } else if (count === 1) {
          tooltip = "1 linked client";
        } else {
          tooltip = `${count} linked clients`;
        }
        return tooltip;
      },
      spotlightOpen() {
        return !!this.pendingApproval && !this.spotlightDismissed;
      },
    },
    watch: {
      pendingApproval() {
        this.spotlightDismissed = false;
      },
      spotlightOpen() {
        this.updateSpotlight();
      },
    },
    mounted() {
      this.updateSpotlight();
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
      async updateSpotlight() {
        // Wait for the request text to render, or the popover is placed too low
        await this.$nextTick();
        if (this.spotlightOpen) {
          this.$refs.spotlight.open(this.$refs.cliButton);
          this.applySpotlightArrowShadow();
        } else {
          this.$refs.spotlight.close();
        }
      },
      applySpotlightArrowShadow() {
        const popover = this.$refs.spotlight;
        const boxShadow = getComputedStyle(popover).boxShadow;
        const arrow = popover.shadowRoot.querySelector("#arrow");
        arrow.style.filter = boxShadowToDropShadow(boxShadow);
        // Keep the shadow off the box; the arrow sits below it with --align: top
        arrow.style.clipPath = "inset(0 -30px -30px -30px)";
      },
      spotlightConfigure() {
        this.spotlightDismissed = true;
        this.trigger(AppEvent.openCliConfig);
      },
      spotlightReview() {
        this.spotlightDismissed = true;
        this.trigger(AppEvent.openCliApproval);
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

// Matches the Noty approval notification in noty.scss
.cli-spotlight {
  --align: top;
  width: 325px;
  background: var(--notif-bg);
  color: var(--notif-fg);
  border: 0;
  border-radius: 4px;
  box-shadow: var(--notif-shadow);

  > main {
    position: relative;
    padding: 0;
  }
}

.cli-spotlight-body {
  font-size: 1rem;
  line-height: 1.6;
  padding: 1rem 2.25rem 1rem 1rem;
}

.cli-spotlight-close {
  position: absolute;
  top: 0.4rem;
  right: 0.4rem;
  display: flex;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--notif-close-fg);
  cursor: pointer;

  &:hover {
    color: var(--notif-close-fg-hover);
  }

  .material-icons {
    font-size: 20px;
  }
}

.cli-spotlight-actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
  padding: 0 0.8rem 1rem;
}
</style>
