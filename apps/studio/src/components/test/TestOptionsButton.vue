<template>
  <div class="test-options">
    <div
      v-if="open"
      class="test-options-overlay"
    >
      <label
        v-for="option in options"
        :key="option.value"
        class="test-option"
      >
        <input
          type="radio"
          :value="option.value"
          :checked="cliIcon === option.value"
          @change="setCliIcon(option.value)"
        >
        {{ option.label }}
      </label>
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
import { mapMutations, mapState } from "vuex";

export default Vue.extend({
  data() {
    return {
      open: false,
      options: [
        { value: "default", label: "Default" },
        { value: "cli", label: "CLI icon: \"CLI\"" },
        { value: "ai", label: "CLI icon: \"AI\"" },
        { value: "bot", label: "CLI icon: bot" },
        { value: "remote-control", label: "CLI icon: remote control" },
        { value: "lucide-bot", label: "CLI icon: Lucide bot" },
      ],
    };
  },
  computed: {
    ...mapState("test", ["cliIcon"]),
  },
  methods: {
    ...mapMutations("test", ["setCliIcon"]),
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
  margin: 0 0.5rem 0.5rem 0;
  padding: 0.5rem;
  border-radius: 6px;
  background: var(--query-editor-bg, #252525);
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.4);
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.test-option {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  white-space: nowrap;
  cursor: pointer;
}
</style>
