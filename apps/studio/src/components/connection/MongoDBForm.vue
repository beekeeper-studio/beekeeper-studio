<template>
  <div class="mongodb-form">
    <div class="form-group">
      <!-- NOTE(@day): this means that the password will be stored plaintext, we need a better solution -->
      <label for="url" required>
        Database URL <personal-credential-icon category="sharePassword" />
      </label>
      <input v-model="config.url" id="url" type="text" class="form-control" name="url" :disabled="credDisabled('sharePassword')">
    </div>
    <div class="form-group">
      <label for="defaultDatabase">Default Database</label>
      <input type="text" class="form-control" v-model="config.defaultDatabase" :disabled="disabled">
    </div>
    <common-advanced :config="config" :disabled="disabled" />
  </div>
</template>

<script lang="ts">
import CredentialFieldMixin from './CredentialFieldMixin'
import CommonAdvanced from './CommonAdvanced.vue'

export default {
  mixins: [CredentialFieldMixin],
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
