<template>
  <div class="config-page-content">
    <p>
      Command-line tools and other apps can read from Beekeeper Studio
      through a local socket.
    </p>
    <h3>Authorized Clients</h3>
    <control-row
      v-for="client in clients"
      :key="client.id"
      :title="client.name"
      :description="`Authorized ${$bks.timeAgo(client.authorizedAt)}`"
    >
      <button
        type="button"
        class="btn btn-flat"
        @click.prevent="revokeClient(client.id)"
      >
        Revoke
      </button>
    </control-row>
    <p
      v-if="!clients.length"
      class="text-muted"
    >
      No authorized clients
    </p>
  </div>
</template>

<script lang="ts">
import Vue from "vue";
import { mapActions, mapState } from "vuex";
import ControlRow from "@/components/common/ControlRow.vue";

export default Vue.extend({
  components: {
    ControlRow,
  },
  computed: {
    ...mapState("cli", ["clients"]),
  },
  methods: {
    ...mapActions("cli", ["revokeClient"]),
  },
});
</script>
