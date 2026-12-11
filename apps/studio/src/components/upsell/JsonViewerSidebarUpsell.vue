<template>
  <div class="community-overlay">
    <div class="community-overlay-header">
      <img
        class="community-overlay-logo"
        :src="logoUrl"
        alt=""
      >
      <h3 class="community-overlay-title">
        Upgrade required for the JSON row viewer
      </h3>
    </div>
    <p class="community-overlay-body">
      View any row as JSON. Super useful when working with wide tables or complex nested data.
    </p>
    <upsell-buttons />
  </div>
</template>
<script lang="js">
import UpsellButtons from './common/UpsellButtons.vue';
import logoUrl from '@/assets/logo.svg'

export default {
  components: { UpsellButtons },
  data: () => ({ logoUrl }),
}
</script>
