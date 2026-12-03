<template>
  <div class="test-options">
    <div
      v-if="open"
      class="test-options-overlay"
    >
      <div class="test-option-group-title">
        CLI approval
      </div>
      <button
        type="button"
        class="btn btn-flat btn-small"
        @click="requestTestApproval"
      >
        Request as Claude Code
      </button>
      <button
        type="button"
        class="btn btn-flat btn-small"
        @click="clearPendingApproval"
      >
        Reset
      </button>
    </div>
    <button
      type="button"
      class="test-options-toggle"
      title="Test options"
      @click="open = !open"
    >
      <span class="material-icons">science</span>
    </button>
  </div>
</template>

<script lang="ts">
import Vue from "vue";
import { mapActions, mapState } from "vuex";

export default Vue.extend({
  data() {
    return {
      open: false,
    };
  },
  computed: {
    ...mapState("cli", ["pendingApproval"]),
  },
  methods: {
    ...mapActions("cli", ["denyPendingApproval"]),
    async requestTestApproval() {
      try {
        await this.$util.send("cliServer/testRequestApproval");
      } catch (error) {
        this.$noty.error(error.message);
      }
    },
    async clearPendingApproval() {
      if (this.pendingApproval) {
        this.denyPendingApproval();
      }
      await this.$util.send("cliServer/testClearPendingApproval");
    },
  },
});
</script>

<style lang="scss" scoped>
.test-options {
  position: fixed;
  right: 0;
  bottom: 3rem;
  z-index: 10000;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 0.5rem;
}

.test-options-toggle {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 2rem;
  height: 2rem;
  padding: 0;
  border: none;
  border-radius: 6px 0 0 6px;
  background: var(--theme-primary);
  color: white;
  cursor: pointer;
}

.test-options-overlay {
  margin: 0 0.5rem;
  padding: 1rem;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  background: var(--panel-bg);
  color: var(--text);
  border: var(--panel-border);
  border-radius: var(--panel-border-radius);
  box-shadow: var(--panel-shadow);
}

.test-option-group-title {
  font-size: 0.75rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--text-dark);
}
</style>
