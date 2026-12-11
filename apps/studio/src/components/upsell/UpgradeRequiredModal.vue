<template>
  <portal to="modals">
    <modal
      class="vue-dialog beekeeper-modal upgrade-modal"
      :class="{ 'upgrade-modal--video': videoOpen }"
      name="upgrade-modal"
      height="auto"
      @opened="focusDialog"
      @closed="videoOpen = false"
    >
      <div v-kbd-trap="true">
        <button
          class="close-btn btn btn-icon"
          @click.prevent="close"
          aria-label="Close"
          ref="closeButton"
        >
          <i class="material-icons">clear</i>
        </button>
        <upgrade-panel
          :key="panelKey"
          :feature-name="featureName"
          feature-videos
          @started-trial="close"
          @video-toggled="videoOpen = $event"
        />
      </div>
    </modal>
  </portal>
</template>

<script lang="ts">
import { AppEvent } from '@/common/AppEvent'
import Vue from 'vue'
import UpgradePanel from './UpgradePanel.vue'

export default Vue.extend({
  components: { UpgradePanel },
  data() {
    return {
      featureName: null as string | null,
      videoOpen: false,
      // Remounts the panel on each show, so a clip left open last time
      // doesn't reappear.
      panelKey: 0,
    }
  },
  methods: {
    focusDialog() {
      this.$nextTick(() => {
        this.$refs.closeButton.focus()
      })
    },
    showModal(featureName?: string | null) {
      if (this.$store.getters.isCommunity) {
        this.featureName = featureName || null
        this.panelKey++
        this.$modal.show('upgrade-modal')
      }
    },
    close() {
      this.$modal.hide('upgrade-modal')
    }
  },
  mounted() {
    this.$root.$on(AppEvent.upgradeModal, this.showModal)

  },
  beforeDestroy() {
    this.$root.$off(AppEvent.upgradeModal, this.showModal)
  }
})
</script>
