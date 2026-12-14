<template>
  <span
    class="coolicons cli-icon"
    v-html="filled ? terminalFillIcon : terminalLineIcon"
  />
</template>

<script lang="ts">
import Vue from "vue";
import terminalLineIcon from "@coolicons/svg/line/regular/terminal.svg?raw";
import terminalFillIcon from "@coolicons/svg/fill/regular/terminal.svg?raw";

export default Vue.extend({
  props: {
    filled: {
      type: Boolean,
      default: false,
    },
  },
  data() {
    return {
      terminalLineIcon,
      terminalFillIcon,
    };
  },
});
</script>

<style lang="scss" scoped>
.cli-icon {
  display: inline-flex;
}
</style>
