<template>
  <input
    v-if="!askable"
    type="checkbox"
    :checked="value === 'allow'"
    :disabled="disabled"
    @change="$emit('input', $event.target.checked ? 'allow' : 'deny')"
  >
  <select
    v-else
    class="auto-width"
    :value="value"
    :disabled="disabled"
    @change="$emit('input', $event.target.value)"
  >
    <option
      v-for="option in options"
      :key="option.value"
      :value="option.value"
    >
      {{ option.label }}
    </option>
  </select>
</template>

<script lang="ts">
import Vue, { PropType } from "vue";
import type { QueryPermission } from "@/cli/protocol";

export default Vue.extend({
  props: {
    value: {
      type: String as PropType<QueryPermission>,
      required: true,
    },
    disabled: Boolean,
    askable: Boolean,
  },
  computed: {
    options() {
      return [
        { value: "allow", label: "Allow" },
        ...(this.askable ? [{ value: "always-ask", label: "Always ask" }] : []),
        { value: "deny", label: "Deny" },
      ];
    },
  },
});
</script>
