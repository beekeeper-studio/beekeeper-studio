<template>
  <i
    v-if="credentialPersonal && credentialPersonal(category)"
    class="material-icons personal-credential-icon"
    v-tooltip="'Personal: each member sets their own value'"
  >person</i>
</template>
<script lang="ts">
import Vue from 'vue'

export default Vue.extend({
  props: {
    category: { type: String, required: true },
  },
  inject: {
    credentialPersonal: { default: null },
  },
})
</script>
<style lang="scss" scoped>
.personal-credential-icon {
  font-size: 1em;
  vertical-align: middle;
  margin-left: 0.25rem;
}
</style>
