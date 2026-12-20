<template>
  <div class="with-connection-type">
    <div class="form-group col">
      <label for="connectionMethod">Connection Method</label>
      <select name="connectionMethod" id="" v-model="config.sqlAnywhereOptions.mode" :disabled="disabled">
        <option value="server">
          Server
        </option>
        <option value="file">
          File
        </option>
      </select>
    </div>
    <common-server-inputs :support-complex-s-s-l="false" :config="config" v-show="isServer" :disabled="disabled">
      <div class="form-group expand">
        <label for="serverName">Server Name</label>
        <masked-input
          :value="config.sqlAnywhereOptions.serverName"
          @input="val => config.sqlAnywhereOptions.serverName = val"
          :disabled="disabled"
        />
      </div>
    </common-server-inputs>
    <div v-show="!isServer" class="">
      <div class="row gutter">
        <div class="col s6 form-group">
          <label for="user">User <personal-credential-icon category="shareUser" /></label>
          <masked-input
            :value="config.username"
            @input="val => config.username = val"
            :disabled="credDisabled('shareUser')"
          />
        </div>
        <div class="col s6 form-group">
          <label for="password">Password <personal-credential-icon category="sharePassword" /></label>
          <password-input v-model="config.password" :disabled="credDisabled('sharePassword')" />
        </div>
      </div>
      <div class="form-group expand">
        <label for="serverName">Server Name</label>
        <masked-input
          :value="config.sqlAnywhereOptions.serverName"
          @input="val => config.sqlAnywhereOptions.serverName = val"
          :disabled="disabled"
        />
      </div>
      <div class="form-group expand">
        <label for="databaseName">Database Name</label>
        <input type="text" class="form-control" v-model="config.defaultDatabase" :disabled="disabled">
      </div>
      <div class="form-group col">
        <div class="form-group">
          <label for="filepath">Filepath</label>
          <file-picker
            v-model="config.sqlAnywhereOptions.databaseFile"
            input-id="filepath"
            editable
            :disabled="disabled"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<script>
import CredentialFieldMixin from './CredentialFieldMixin'
import CommonServerInputs from './CommonServerInputs.vue'
import FilePicker from "@/components/common/form/FilePicker.vue"
import MaskedInput from '@/components/MaskedInput.vue'
import PasswordInput from '@/components/common/form/PasswordInput.vue'

export default {
  mixins: [CredentialFieldMixin],
  components: { CommonServerInputs, FilePicker, MaskedInput, PasswordInput },
  props: {
    config: Object,
    disabled: {
      type: Boolean,
      default: false
    }
  },
  computed: {
    isServer() {
      return this.config.sqlAnywhereOptions.mode === 'server';
    },
  }
}
</script>

<style>

</style>
