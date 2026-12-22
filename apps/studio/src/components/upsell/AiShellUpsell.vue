<template>
  <!-- What a Community user sees in the SQL AI shell tab: the regular upgrade
       panel, with the AI shell row on top and its demo clip already open. -->
  <div
    class="ai-shell-upsell"
    :class="{ 'ai-shell-upsell--video-side': videoOpen && videoPlacement === 'side' }"
  >
    <upgrade-panel
      v-if="roomWidth"
      feature-name="SQL AI Shell"
      standalone
      feature-videos
      :video-placement="videoPlacement"
      @video-toggled="videoOpen = $event"
    />
  </div>
</template>

<script lang="ts">
import Vue from "vue";
import UpgradePanel from "./UpgradePanel.vue";

// The panel (560px) plus the clip beside it (280px) plus some margin.
const SIDE_VIDEO_MIN_WIDTH = 560 + 280 + 32

export default Vue.extend({
  components: { UpgradePanel },
  data() {
    return {
      videoOpen: false,
      // Width of the tab area. The panel waits for it, so the clip opens in
      // the right place (beside the panel, or under the feature list) on the
      // first render.
      roomWidth: 0,
      observer: null as ResizeObserver | null,
    };
  },
  computed: {
    videoPlacement(): string {
      return this.roomWidth >= SIDE_VIDEO_MIN_WIDTH ? "side" : "inline";
    },
  },
  mounted() {
    // The tab can mount while hidden (zero width), so keep watching its size
    // and only render the panel once there's a real width to go by.
    const area = this.area();
    this.observer = new ResizeObserver(() => this.measure());
    if (area) this.observer.observe(area);
    this.measure();
  },
  beforeDestroy() {
    this.observer?.disconnect();
  },
  methods: {
    area(): HTMLElement | null {
      return (this.$el as HTMLElement).closest(".upgrade-panel-tab-wrapper") ?? this.$el.parentElement;
    },
    measure() {
      const width = this.area()?.clientWidth ?? 0;
      if (width > 0) this.roomWidth = width;
    },
  },
});
</script>
