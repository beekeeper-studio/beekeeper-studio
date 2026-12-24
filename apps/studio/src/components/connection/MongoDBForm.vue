<template>
  <div class="mongodb-form">
    <div class="form-group">
      <!-- NOTE(@day): this means that the password will be stored plaintext, we need a better solution -->
      <label for="url" required>
        Database URL
      </label>
      <input v-model="config.url" id="url" type="text" class="form-control" name="url" :disabled="disabled">
    </div>
    <div class="form-group">
      <label for="defaultDatabase">Default Database</label>
      <input type="text" class="form-control" v-model="config.defaultDatabase" :disabled="disabled">
    </div>
    <div class="form-group">
      <label for="mongoLegacyServer" class="checkbox-group">
        <input
          :disabled="disabled"
          class="form-control"
          id="mongoLegacyServer"
          type="checkbox"
          name="mongoLegacyServer"
          v-model="config.options.mongoLegacyServer"
        >
        <span>Legacy server (MongoDB 4.0)</span>
        <i
          class="material-icons help-icon"
          v-tooltip="'Connects with an older driver that supports MongoDB 4.0. Not needed for MongoDB 4.2 or newer.'"
        >help_outlined</i>
      </label>
    </div>
    <common-advanced :config="config" />
  </div>
</template>

<script lang="ts">
import CommonAdvanced from './CommonAdvanced.vue'

export default {
  components: { CommonAdvanced },
  props: {
    config: Object,
    disabled: {
      type: Boolean,
      default: false
    }
  }
}
</script>

<style>

</style>
