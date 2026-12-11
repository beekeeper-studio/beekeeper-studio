<template>
  <section
    class="connection-upsell"
    :class="{
      'connection-upsell--open': open,
      'connection-upsell--video-side': open && videoOpen && videoPlacement === 'side',
    }"
  >
    <div class="connection-upsell-header">
      <button
        type="button"
        class="btn btn-icon connection-upsell-toggle"
        :aria-expanded="String(open)"
        :aria-label="open ? 'Hide what is included' : 'Show what is included'"
        @click.prevent="open = !open"
      >
        <i class="material-icons">chevron_right</i>
      </button>
      <div
        class="connection-upsell-text"
        @click="open = !open"
      >
        <h3 class="connection-upsell-title">
          {{ title }}
        </h3>
        <p class="connection-upsell-subtitle">
          {{ subtitle }}
        </p>
      </div>
      <button
        v-if="trialAvailable"
        type="button"
        class="btn btn-primary"
        @click.prevent="startTrial"
      >
        Start trial
      </button>
      <button
        v-else
        type="button"
        class="btn btn-primary"
        @click.prevent="buyLicense"
      >
        Upgrade
      </button>
    </div>
    <upgrade-panel
      v-if="open"
      :show-header="false"
      :show-buttons="false"
      feature-videos
      :video-placement="videoPlacement"
      @video-toggled="videoOpen = $event"
    />
  </section>
</template>

<script lang="ts">
import Vue from 'vue'
import { mapGetters } from 'vuex'
import { AppEvent } from '@/common/AppEvent'
import globals from '@/common/globals'
import UpgradePanel from './UpgradePanel.vue'

const PRICING_URL = 'https://www.beekeeperstudio.io/pricing'

// The card (560px) plus the clip's side panel (280px), with a little margin.
const SIDE_VIDEO_MIN_WIDTH = 560 + 280 + 32

// The upgrade prompt under the New Connection form: one line saying where
// the user stands (on the trial, trial available, or Community), with the
// full upgrade panel a click away.
export default Vue.extend({
  components: { UpgradePanel },
  data() {
    return {
      open: false,
      videoOpen: false,
      // Width of the area the card sits in. The clip opens beside the card
      // when there's room for both, otherwise under the feature list.
      roomWidth: 0,
    }
  },
  computed: {
    videoPlacement(): string {
      return this.roomWidth >= SIDE_VIDEO_MIN_WIDTH ? 'side' : 'inline'
    },
    ...mapGetters('licenses', ['isTrial', 'licenseDaysLeft', 'noLicensesFound']),
    trialAvailable(): boolean {
      return this.noLicensesFound
    },
    // Left in a trial that is still running. The status says "trial" for an
    // expired one too, so check the days.
    onTrial(): boolean {
      return this.isTrial && this.licenseDaysLeft > 0
    },
    title(): string {
      if (this.onTrial) {
        if (this.licenseDaysLeft >= globals.freeTrialDays) {
          return `${globals.freeTrialDays} day free trial activated`
        }
        const days = this.licenseDaysLeft
        return `${days} ${days === 1 ? 'day' : 'days'} left on your free trial`
      }
      if (this.trialAvailable) return `${globals.freeTrialDays} day free trial of all premium features`
      return 'Upgrade Beekeeper Studio'
    },
    subtitle(): string {
      if (this.onTrial) return 'You have full access to the JSON Sidebar, AI Shell, Import/Export, and more...'
      if (this.trialAvailable) return 'JSON Sidebar, SSO DB auth, AI Shell, and more.'
      return 'JSON Sidebar, AI Shell, SSO DB Auth, and more'
    },
  },
  watch: {
    // Collapsing the card removes the panel, and its clip with it.
    open(isOpen: boolean) {
      if (!isOpen) this.videoOpen = false
    },
  },
  mounted() {
    this.measure()
    window.addEventListener('resize', this.measure)
  },
  beforeDestroy() {
    window.removeEventListener('resize', this.measure)
  },
  methods: {
    measure() {
      // The connection page's scroll area, not the narrow column the card
      // sits in: the clip can hang outside that column.
      const el = this.$el as HTMLElement
      const area = el.closest('.connection-main') ?? el.parentElement
      this.roomWidth = area?.clientWidth ?? 0
    },
    startTrial() {
      this.$store.dispatch('licenses/add', { trial: true })
    },
    buyLicense() {
      this.$native.openLink(PRICING_URL)
      this.$root.$emit(AppEvent.enterLicense)
    },
  },
})
</script>
