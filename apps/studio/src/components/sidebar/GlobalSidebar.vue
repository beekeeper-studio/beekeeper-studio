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
      v-tooltip="approved ? 'Approved clients' : 'No approved clients'"
      menu
    >
      <span
        v-if="cliIcon === 'cli' || cliIcon === 'ai'"
        class="cli-acronym"
      >{{ cliIcon === 'cli' ? 'CLI' : 'AI' }}</span>
      <span
        v-else-if="cliIcon === 'bot'"
        class="material-icons-outlined"
      >smart_toy</span>
      <svg
        v-else-if="cliIcon === 'remote-control'"
        class="cli-svg-icon"
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 24 24"
        fill="currentColor"
      ><path d="M17.0001 12C17.5524 12 18.0001 12.4477 18.0001 13V22H16.0001V14H8.00015V22H6.00015V13C6.00015 12.4477 6.44786 12 7.00015 12H17.0001ZM12.0001 16V18H10.0001V16H12.0001ZM12.0001 6C14.3491 6 16.3827 7.34978 17.3678 9.31602L15.5787 10.2108C14.922 8.89991 13.5662 8 12.0001 8C10.4341 8 9.07833 8.89991 8.42163 10.2108L6.63247 9.31602C7.61755 7.34978 9.65122 6 12.0001 6ZM12.0001 2C15.9153 2 19.3049 4.24991 20.9466 7.5273L19.1576 8.42242C17.8443 5.80019 15.1325 4 12.0001 4C8.86783 4 6.15596 5.80019 4.84271 8.42242L3.05371 7.5273C4.69541 4.24991 8.08503 2 12.0001 2Z" /></svg>
      <svg
        v-else-if="cliIcon === 'lucide-bot'"
        class="cli-svg-icon"
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d="M12 8V4H8" />
        <rect
          width="16"
          height="12"
          x="4"
          y="8"
          rx="2"
        />
        <path d="M2 14h2" />
        <path d="M20 14h2" />
        <path d="M15 13v2" />
        <path d="M9 13v2" />
      </svg>
      <span
        v-else
        class="material-icons-outlined"
      >settings_remote</span>
      <span
        v-if="pendingApproval"
        class="cli-pending-badge"
      />
      <x-menu>
        <x-menuitem
          v-for="client in clients"
          :key="client.id"
        >
          <x-label>{{ client.name }}</x-label>
        </x-menuitem>
        <x-menuitem
          v-if="!clients.length"
          disabled
        >
          <x-label>No approved clients</x-label>
        </x-menuitem>
        <hr>
        <x-menuitem @click.prevent="openCliConfig">
          <x-label>Settings</x-label>
        </x-menuitem>
      </x-menu>
    </x-button>
    <core-account-button v-if="$store.state.workspaceId > 0" />
  </div>
</template>

<script>
  import { mapActions, mapGetters, mapState } from "vuex";
  import { AppEvent } from "@/common/AppEvent";
  import CoreAccountButton from './core/CoreAccountButton.vue'
  export default {
    props: ['activeItem'],
    data() {
      return {
        grantsListenerId: null,
      };
    },
    computed: {
      ...mapState("cli", ["clients", "pendingApproval"]),
      ...mapGetters("cli", ["approved"]),
      ...mapState("test", ["cliIcon"]),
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
