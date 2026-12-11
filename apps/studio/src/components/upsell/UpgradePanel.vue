<template>
  <div
    class="upgrade-panel vue-dialog"
    :class="{
      'upgrade-panel--standalone': standalone,
      'upgrade-panel--wide': wide,
      'upgrade-panel--embedded': !showHeader,
      'upgrade-panel--video-inline': videoInline,
    }"
  >
    <div class="upgrade-panel-body">
      <div
        v-if="showHeader"
        class="upgrade-panel-header"
      >
        <img
          class="upgrade-panel-logo"
          :src="logoUrl"
          alt="Beekeeper Studio"
        >
        <div class="upgrade-panel-heading">
          <h3 class="upgrade-panel-title">
            {{ headingText }}
          </h3>
          <p class="upgrade-panel-subtitle">
            {{ descriptionText }}
          </p>
        </div>
      </div>
      <slot />
      <div
        v-if="showFeatures"
        class="upgrade-feature-list"
      >
        <component
          :is="hasVideo(feature) ? 'button' : 'div'"
          v-for="feature in features"
          :key="feature.id"
          class="upgrade-feature"
          :class="[`upgrade-feature--${feature.id}`, {
            'upgrade-feature--selected': feature.id === matchedFeatureId,
            'upgrade-feature--playable': hasVideo(feature),
            'upgrade-feature--playing': feature.id === videoFeatureId,
          }]"
          :type="hasVideo(feature) ? 'button' : null"
          :aria-pressed="hasVideo(feature) ? String(feature.id === videoFeatureId) : null"
          :aria-label="hasVideo(feature) ? `${feature.title}: watch demo` : null"
          @click="hasVideo(feature) && toggleVideo(feature)"
        >
          <i class="material-icons upgrade-feature-icon">{{ feature.icon }}</i>
          <span class="upgrade-feature-title">{{ feature.title }}</span>
          <span class="upgrade-feature-blurb">{{ feature.blurb }}</span>
          <span
            v-if="hasVideo(feature)"
            class="upgrade-feature-demo"
            aria-hidden="true"
          >
            <i class="material-icons">play_arrow</i>
            <span>{{ feature.id === videoFeatureId ? 'Playing' : 'Demo' }}</span>
          </span>
          <i
            v-else-if="feature.id === matchedFeatureId"
            class="material-icons upgrade-feature-lock"
            aria-label="Requires a paid license"
          >lock</i>
        </component>
        <a
          href="#"
          class="upgrade-feature-more"
          @click.prevent="learnMore"
        >
          <span>…and much much more. See the full list</span>
          <i class="material-icons">arrow_forward</i>
        </a>
      </div>
      <upgrade-testimonials v-if="showTestimonials" />
    </div>
    <upsell-buttons
      v-if="showButtons"
      @started-trial="$emit('started-trial')"
    />
    <div class="upgrade-assurances">
      <span
        class="upgrade-assurance"
        tabindex="0"
        v-tooltip="'Subscribe for 12 months or more and keep every version released during your subscription, forever.'"
      >
        <i class="material-icons">all_inclusive</i>
        <span>Lifetime access</span>
      </span>
      <span
        class="upgrade-assurance"
        tabindex="0"
        v-tooltip="'Not for you? Get a full refund within 30 days of purchase, no questions asked.'"
      >
        <i class="material-icons">verified_user</i>
        <span>30 day money back guarantee</span>
      </span>
    </div>
    <transition name="upgrade-video">
      <aside
        v-if="videoFeature"
        class="upgrade-video-panel"
        aria-label="Feature video"
      >
        <div class="upgrade-video-header">
          <i
            class="material-icons upgrade-feature-icon"
            :class="`upgrade-video-icon--${videoFeature.id}`"
          >{{ videoFeature.icon }}</i>
          <h4 class="upgrade-video-title">
            {{ videoFeature.title }}
          </h4>
          <button
            class="btn btn-icon upgrade-video-close"
            aria-label="Close video"
            @click.prevent="videoFeatureId = null"
          >
            <i class="material-icons">clear</i>
          </button>
        </div>
        <div class="upgrade-video-frame">
          <video
            :key="videoFeature.id"
            class="upgrade-video"
            :src="videoFeature.video"
            :aria-label="`${videoFeature.title} demo`"
            autoplay
            muted
            loop
            playsinline
          />
        </div>
      </aside>
    </transition>
  </div>
</template>

<script lang="ts">
import Vue from 'vue'
import UpsellButtons from './common/UpsellButtons.vue'
import UpgradeTestimonials from './UpgradeTestimonials.vue'
import logoUrl from '@/assets/logo.svg'
import editableResultsVideo from '@/assets/videos/editable-query-results.mp4'
import jsonSidebarVideo from '@/assets/videos/json-sidebar.mp4'
import aiShellVideo from '@/assets/videos/sql-ai-shell.mp4'
import importExportVideo from '@/assets/videos/import-export.mp4'
import cloudSyncVideo from '@/assets/videos/cloud-sync.mp4'
import enterpriseVideo from '@/assets/videos/enterprise-connectivity.mp4'

const UPGRADE_URL = 'https://www.beekeeperstudio.io/upgrade'

// Modal (560px) + video panel (280px) + some breathing room either side.
const AUTO_OPEN_MIN_WIDTH = 920

interface Feature {
  id: string
  title: string
  blurb: string
  // Material icon name.
  icon: string
  // Feature names (as passed in featureName, lowercased) that point at this
  // row. The matching row moves to the top and gets highlighted.
  matches: string[]
  // Short looping demo clip (vertical, 9:16). Rows with one open it in a
  // side panel when clicked.
  video?: string
}

const PAID_FEATURES: Feature[] = [
  {
    id: 'ai',
    title: 'SQL AI shell',
    blurb: 'Agent harness with strict permissions',
    icon: 'terminal',
    matches: ['sql ai shell', 'ai shell'],
    video: aiShellVideo,
  },
  {
    id: 'import-export',
    title: 'Import & Export',
    blurb: 'Get data in & out easily. CSV, Excel, or JSON',
    icon: 'import_export',
    matches: ['import from file', 'multi-table export'],
    video: importExportVideo,
  },
  {
    id: 'editable-results',
    title: 'Editable query results',
    blurb: 'Edit query output like a table',
    icon: 'edit_note',
    matches: ['editable query results'],
    video: editableResultsVideo,
  },
  {
    id: 'json',
    title: 'JSON sidebar',
    blurb: 'Vertical JSON view for complex tables',
    icon: 'data_object',
    matches: ['json sidebar', 'json row viewer'],
    video: jsonSidebarVideo,
  },
  {
    id: 'cloud',
    title: 'Cloud sync',
    blurb: 'Share queries with dev and support teams',
    icon: 'cloud_sync',
    matches: ['cloud workspaces', 'cloud sync'],
    video: cloudSyncVideo,
  },
  {
    id: 'enterprise',
    title: 'Enterprise connectivity',
    blurb: 'IAM & Entra authentication & 10+ more DBs',
    icon: 'storage',
    matches: ['enterprise authentication'],
    video: enterpriseVideo,
  },
]

export default Vue.extend({
  components: { UpsellButtons, UpgradeTestimonials },
  props: {
    // Name of the feature the user just tried to use, e.g. "Import From File",
    // or a database name when `connection` is set. Drives the heading and,
    // when it matches a row, which feature is highlighted. Null for a generic
    // prompt.
    featureName: {
      type: String,
      default: null
    },
    // The feature is a database the Community Edition can't connect to. The
    // heading reads "... for <name> connections" and the enterprise row is
    // highlighted.
    connection: {
      type: Boolean,
      default: false
    },
    // Full heading override, for surfaces that need their own wording.
    title: {
      type: String,
      default: null
    },
    // Subtitle override.
    description: {
      type: String,
      default: null
    },
    showFeatures: {
      type: Boolean,
      default: true
    },
    // Rotating customer quotes above the buttons. Panels with their own
    // social proof (the AI shell preview) turn this off.
    showTestimonials: {
      type: Boolean,
      default: true
    },
    // When true, the panel adds its own card chrome (surface, radius, shadow)
    // for inline placement. When false it's bare, so a modal supplies chrome.
    standalone: {
      type: Boolean,
      default: false
    },
    // Wider card, for panels with a preview in the default slot.
    wide: {
      type: Boolean,
      default: false
    },
    // Experimental: rows with a demo clip become buttons that open the clip
    // in a side panel to the right of the panel. The side panel sits outside
    // the panel's box, so the surface around the panel needs room for it.
    featureVideos: {
      type: Boolean,
      default: false
    },
    // Where the clip opens. 'side': to the right of the panel (the surface
    // around it makes room). 'inline': below the feature list, inside the
    // panel, for when there's no room to the side.
    videoPlacement: {
      type: String,
      default: 'side'
    },
    // Logo, heading and subtitle. Off when the panel is the expanded body of
    // a card that has its own heading (the connection screen callout).
    showHeader: {
      type: Boolean,
      default: true
    },
    // Trial / upgrade buttons. Off when the surrounding card has its own.
    showButtons: {
      type: Boolean,
      default: true
    }
  },
  data() {
    return {
      logoUrl,
      videoFeatureId: null as string | null,
    }
  },
  computed: {
    videoInline(): boolean {
      return this.videoPlacement === 'inline'
    },
    videoFeature(): Feature | null {
      return PAID_FEATURES.find((f) => f.id === this.videoFeatureId) ?? null
    },
    matchedFeatureId(): string | null {
      if (this.connection) return 'enterprise'
      if (!this.featureName) return null
      const name = this.featureName.toLowerCase()
      return PAID_FEATURES.find((f) => f.matches.includes(name))?.id ?? null
    },
    features(): Feature[] {
      const matched = PAID_FEATURES.find((f) => f.id === this.matchedFeatureId)
      if (!matched) return PAID_FEATURES
      return [matched, ...PAID_FEATURES.filter((f) => f !== matched)]
    },
    headingText(): string {
      if (this.title) return this.title
      if (this.featureName && this.connection) return `Upgrade required for ${this.featureName} connections`
      if (this.featureName) return `Upgrade required for ${this.featureName}`
      return 'Upgrade Beekeeper Studio'
    },
    descriptionText(): string {
      if (this.description) return this.description
      if (!this.showFeatures) return 'Not included in the Community Edition.'
      // Rows only reveal "Demo" on hover, so the subtitle says they're
      // clickable.
      if (this.featureVideos) {
        return this.featureName
          ? 'You’ll also unlock these other snazzy features. Click one to see it in action.'
          : 'Unlock a full suite of power tools. Click one to see it in action.'
      }
      return this.featureName
        ? 'You’ll also unlock these other snazzy features…'
        : 'Unlock a full suite of power tools, including…'
    }
  },
  mounted() {
    // Opened because the user hit a locked feature that has a clip: show it
    // straight away, if the window is wide enough for the modal plus the
    // video panel.
    const matched = PAID_FEATURES.find((f) => f.id === this.matchedFeatureId)
    if (matched && this.hasVideo(matched) && window.innerWidth >= AUTO_OPEN_MIN_WIDTH) {
      this.videoFeatureId = matched.id
    }
  },
  watch: {
    videoFeatureId(id: string | null) {
      this.$emit('video-toggled', !!id)
    }
  },
  methods: {
    hasVideo(feature: Feature): boolean {
      return this.featureVideos && !!feature.video
    },
    toggleVideo(feature: Feature) {
      this.videoFeatureId = this.videoFeatureId === feature.id ? null : feature.id
    },
    learnMore() {
      this.$native.openLink(UPGRADE_URL)
    }
  }
})
</script>
