<template>
  <div class="with-connection-type hana-form">
    <div class="row gutter">
      <div class="col s9 form-group">
        <label for="hanaHost">Host</label>
        <masked-input
          id="hanaHost"
          :value="config.host"
          placeholder="localhost or <id>.hana.<region>.hanacloud.ondemand.com"
          @input="val => config.host = val"
          :disabled="disabled"
        />
      </div>
      <div class="col s3 form-group">
        <label for="hanaPort">
          Port
          <i
            class="material-icons help-icon"
            v-tooltip="'SAP HANA Cloud uses 443. On-premise uses 3<instance>13 (SystemDB/MDC), 3<instance>15, or 3<instance>41 (tenant SQL).'"
          >help_outlined</i>
        </label>
        <masked-input
          id="hanaPort"
          :value="config.port"
          :type="'number'"
          @input="val => config.port = val"
          :disabled="disabled"
        />
      </div>
    </div>

    <common-ssl
      :config="config"
      :support-complex-s-s-l="true"
      :disabled="disabled"
    />

    <div class="form-group">
      <label for="hanaAuthType">Authentication Method</label>
      <select
        id="hanaAuthType"
        class="form-control"
        v-model="authType"
        :disabled="disabled"
      >
        <option
          v-for="t in authTypes"
          :key="t.value"
          :value="t.value"
        >
          {{ t.name }}
        </option>
      </select>
    </div>

    <div v-if="authType === HanaAuthType.Password" class="row gutter">
      <div class="col s6 form-group">
        <label for="hanaUser">User</label>
        <masked-input
          id="hanaUser"
          :value="config.username"
          @input="val => config.username = val"
          :disabled="disabled"
        />
      </div>
      <div class="col s6 form-group">
        <label for="hanaPassword">Password</label>
        <password-input
          id="hanaPassword"
          v-model="config.password"
          :disabled="disabled"
        />
      </div>
    </div>

    <div v-else-if="authType === HanaAuthType.JWT" class="form-group">
      <label for="hanaJwt">JWT Token</label>
      <password-input
        id="hanaJwt"
        v-model="jwtToken"
        :disabled="disabled"
      />
      <small class="help text-muted">
        Single-use bearer token issued by a configured SAP HANA JWT identity provider.
      </small>
    </div>

    <div v-else-if="authType === HanaAuthType.SAML" class="form-group">
      <label for="hanaSaml">SAML Assertion</label>
      <textarea
        id="hanaSaml"
        class="form-control"
        rows="4"
        spellcheck="false"
        v-model="samlAssertion"
        :disabled="disabled"
      />
      <small class="help text-muted">
        XML SAML assertion issued by a configured SAP HANA SAML identity provider.
      </small>
    </div>

    <div v-else-if="authType === HanaAuthType.X509">
      <div class="form-group">
        <label for="hanaX509Cert">X.509 Certificate &amp; Private Key (PEM file or PEM text)</label>
        <file-picker
          v-model="x509Cert"
          :disabled="disabled"
        />
        <small class="help text-muted">
          PEM bundle containing the client X.509 certificate, chain, and private key.
        </small>
      </div>
      <div class="form-group">
        <label for="hanaX509Pass">Private Key Passphrase <span class="optional-text">(optional)</span></label>
        <password-input
          id="hanaX509Pass"
          v-model="x509KeyPassword"
          :disabled="disabled"
        />
      </div>
    </div>

    <div class="form-group expand">
      <label for="hanaDatabase">
        Tenant Database <span class="optional-text">(optional)</span>
        <i
          class="material-icons help-icon"
          v-tooltip="'Used for on-premise MDC routing via port 3<instance>13. Leave blank for SAP HANA Cloud or direct tenant ports.'"
        >help_outlined</i>
      </label>
      <input
        id="hanaDatabase"
        type="text"
        class="form-control"
        placeholder="Optional on-premise MDC tenant name"
        v-model="config.defaultDatabase"
        :disabled="disabled"
      >
    </div>

    <div class="form-group expand">
      <label for="hanaSchemaFilter">
        Schema Filter <span class="optional-text">(optional)</span>
        <i
          class="material-icons help-icon"
          v-tooltip="'Comma-separated schema names to list in the sidebar. Helpful for large SAP S/4HANA systems.'"
        >help_outlined</i>
      </label>
      <masked-input
        id="hanaSchemaFilter"
        :value="schemaFilter"
        placeholder="e.g. SALES, FINANCE"
        @input="val => schemaFilter = val"
        :disabled="disabled"
      />
    </div>

    <toggle-form-area title="SAP HANA Options">
      <div class="form-group">
        <label class="checkbox-group" for="hanaCompress">
          <input
            id="hanaCompress"
            type="checkbox"
            class="form-control"
            v-model="compress"
            :disabled="disabled"
          >
          <span>Enable LZ4 network compression</span>
        </label>
      </div>
      <div class="form-group">
        <label class="checkbox-group" for="hanaIncludeSystemSchemas">
          <input
            id="hanaIncludeSystemSchemas"
            type="checkbox"
            class="form-control"
            v-model="includeSystemSchemas"
            :disabled="disabled"
          >
          <span>Include internal system schemas (SYS, _SYS_*)</span>
        </label>
      </div>
      <div class="form-group">
        <label class="checkbox-group" for="hanaDisableCesu8">
          <input
            id="hanaDisableCesu8"
            type="checkbox"
            class="form-control"
            v-model="disableCesu8"
            :disabled="disabled"
          >
          <span>Disable CESU-8 encoding (BMP characters only)</span>
        </label>
      </div>
    </toggle-form-area>

    <common-advanced :config="config" :disabled="disabled" />
  </div>
</template>

<script lang="ts">
import Vue from 'vue';
import MaskedInput from '@/components/MaskedInput.vue';
import PasswordInput from '@/components/common/form/PasswordInput.vue';
import FilePicker from '@/components/common/form/FilePicker.vue';
import ToggleFormArea from '@/components/common/ToggleFormArea.vue';
import CommonSsl from './CommonSsl.vue';
import CommonAdvanced from './CommonAdvanced.vue';
import { HanaAuthType, HanaAuthTypes } from '@/lib/db/types';

export default Vue.extend({
  components: {
    MaskedInput,
    PasswordInput,
    FilePicker,
    ToggleFormArea,
    CommonSsl,
    CommonAdvanced,
  },
  props: {
    config: {
      type: Object,
      required: true,
    },
    testing: {
      type: Boolean,
      default: false,
    },
    disabled: {
      type: Boolean,
      default: false,
    },
  },
  data() {
    return {
      HanaAuthType,
      authTypes: HanaAuthTypes,
    };
  },
  created() {
    this.ensureOptions();
  },
  watch: {
    config() {
      this.ensureOptions();
    },
  },
  computed: {
    authType: {
      get(): HanaAuthType {
        return this.config.hanaOptions?.authType || HanaAuthType.Password;
      },
      set(value: HanaAuthType) {
        this.setOption('authType', value);
      },
    },
    jwtToken: {
      get(): string {
        return this.config.hanaOptions?.token || '';
      },
      set(value: string) {
        this.setOption('token', value || undefined);
      },
    },
    samlAssertion: {
      get(): string {
        return this.config.hanaOptions?.assertion || '';
      },
      set(value: string) {
        this.setOption('assertion', value || undefined);
      },
    },
    x509Cert: {
      get(): string {
        return this.config.hanaOptions?.x509Cert || '';
      },
      set(value: string) {
        this.setOption('x509Cert', value || undefined);
      },
    },
    x509KeyPassword: {
      get(): string {
        return this.config.hanaOptions?.x509KeyPassword || '';
      },
      set(value: string) {
        this.setOption('x509KeyPassword', value || undefined);
      },
    },
    schemaFilter: {
      get(): string {
        return this.config.hanaOptions?.schemaFilter || '';
      },
      set(value: string) {
        this.setOption('schemaFilter', value || undefined);
      },
    },
    compress: {
      get(): boolean {
        return this.config.hanaOptions?.compress !== false;
      },
      set(value: boolean) {
        this.setOption('compress', value);
      },
    },
    includeSystemSchemas: {
      get(): boolean {
        return Boolean(this.config.hanaOptions?.includeSystemSchemas);
      },
      set(value: boolean) {
        this.setOption('includeSystemSchemas', value);
      },
    },
    disableCesu8: {
      get(): boolean {
        return Boolean(this.config.hanaOptions?.disableCesu8);
      },
      set(value: boolean) {
        this.setOption('disableCesu8', value);
      },
    },
  },
  methods: {
    ensureOptions() {
      if (this.config && !this.config.hanaOptions) {
        this.$set(this.config, 'hanaOptions', {});
      }
    },
    setOption(key: string, value: any) {
      this.ensureOptions();
      this.$set(this.config.hanaOptions, key, value);
    },
  },
});
</script>

<style lang="scss" scoped>
.optional-text {
  font-style: italic;
  padding-left: 0.2rem;
}

.help-icon {
  font-size: 14px;
  padding-left: 0.25rem;
  opacity: 0.6;
  vertical-align: middle;
}
</style>
