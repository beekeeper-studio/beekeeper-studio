import Vue from 'vue'
import PersonalCredentialIcon from './PersonalCredentialIcon.vue'

// For forms with credential inputs. ConnectionInterface provides the lookups;
// outside it (or for local connections) inputs fall back to `disabled`.
export default Vue.extend({
  components: { PersonalCredentialIcon },
  inject: {
    credentialLocked: { default: null },
  },
  methods: {
    credDisabled(key: string): boolean {
      // `disabled` is a prop on every form using this mixin
      return this.credentialLocked?.(key) ?? (this as any).disabled
    },
  },
})
