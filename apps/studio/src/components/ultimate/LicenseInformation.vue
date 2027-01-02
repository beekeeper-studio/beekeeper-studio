<template>
  <div class="license-information card card-flat padding">
    <h3 class="card-title flex flex-middle">
      <span class="expand">{{ license.email }}</span>
      <a v-if="!licenseStatus.fromFile" @click.prevent="destroy" class="btn btn-danger"><i class="material-icons">delete_outline</i><span>Remove from app</span></a>
    </h3>
    <div class="card-body">
      <table class="simple-table">
        <tr>
          <td>License Type <a href="https://docs.beekeeperstudio.io/">learn more</a></td>
          <td>{{ licenseStatus.fromFile ? "Offline File License" : "Online License" }}</td>
        </tr>
        <template v-if="licenseStatus.fromFile">
          <tr>
            <td>File Path</td>
            <td>{{ licenseStatus.filePath }}</td>
          </tr>
        </template>
        <tr>
          <td>Status</td>
          <td>{{ status }}</td>
        </tr>
        <tr>
          <td>
            {{ subscribed ? "Software Updates" : "Software Updates Until" }}
            <a href="https://docs.beekeeperstudio.io/purchasing/purchasing-a-license/#lifetime-access">learn more</a>
          </td>
          <td>{{ subscribed ? "While subscribed" : license.supportUntil.toLocaleDateString() }}</td>
        </tr>
        <tr>
          <td>Valid for app version</td>
          <td v-if="expiredLifetime">
            {{ license.maxAllowedAppRelease.tagName }} or lower
          </td>
          <td v-else-if="activeLicense">
            Any version
          </td>
          <td v-else>
            No access, new license required
          </td>
        </tr>
      </table>
    </div>
  </div>
</template>
<style scoped>
table.simple-table {
  width: 100%;
  border-collapse: collapse;
}

table.simple-table th,
table.simple-table td {
  padding: 0.25rem;
  padding-left: 0.5rem;
  padding-right: 0.5rem;
}

table.simple-table tr:nth-child(odd) {
  background-color: var(--bg-subtle-a);
  /* Light darkening for odd rows */
}

table.simple-table td:nth-child(2) {
  text-align: right;
}

table.simple-table th {
  text-align: left;
}
.card {
  background: var(--bg-subtle-a);
}
</style>
<script lang="js">
export default {
  props: ['license', 'licenseStatus'],
  computed: {
    activeLicense() {
      return !this.licenseStatus.isValidDateExpired
    },
    expiredLifetime() {
      return this.licenseStatus.isSupportDateExpired && !this.licenseStatus.isValidDateExpired
    },
    // The license server has no "never": a running subscription arrives with
    // supportUntil set to 1 January 2099 UTC. West of UTC that is still 2098
    // on the local clock, so compare the UTC year.
    subscribed() {
      return this.activeLicense && this.license.supportUntil.getUTCFullYear() >= 2099
    },
    status() {
      if (this.expiredLifetime) return "Expired, with lifetime access"
      if (this.activeLicense) return "Active License"
      return "Expired, no lifetime access"
    }
  },
  methods: {
    async destroy() {
      await this.$store.dispatch('licenses/remove', this.license)
    }
  }

}
</script>
