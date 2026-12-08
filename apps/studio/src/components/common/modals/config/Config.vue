<template>
  <div
    class="config"
    :class="{ 'fill-height': fillHeight }"
  >
    <div class="config-nav">
      <div
        role="tablist"
        aria-orientation="vertical"
      >
        <button
          v-for="page in topLevelPages"
          :key="page.id"
          type="button"
          role="tab"
          class="btn nav-btn"
          :class="{ active: page.containsActivePage }"
          :aria-selected="page.containsActivePage ? 'true' : 'false'"
          @click="openTab(page.id)"
        >
          <i
            v-if="typeof page.icon === 'string'"
            class="material-icons"
          >{{ page.icon }}</i>
          <component
            :is="page.icon"
            v-else-if="page.icon"
            class="component-icon"
            filled
          />
          <span :class="{ 'no-icon': !page.icon }">
            {{ page.title }}
          </span>
        </button>
      </div>
    </div>
    <div
      role="tabpanel"
      class="config-content"
    >
      <slot />
    </div>
  </div>
</template>

<script lang="ts">
import Vue from "vue";

export default Vue.extend({
  name: "Config",
  model: {
    prop: "activePageId",
    event: "update:activePageId",
  },
  provide() {
    return { config: this };
  },
  props: {
    /** Id of the page being shown. Bind with `v-model`. */
    activePageId: {
      type: String,
      required: true,
    },
  },
  data() {
    return {
      // Filled by each ConfigPage as it is created, in template order
      pages: [],
      // Ids of previously active pages, most recent last
      history: [] as string[],
      // How the next activePageId change should update the history
      nextChange: "open" as "open" | "back" | "tab",
    };
  },
  computed: {
    topLevelPages() {
      return this.pages.filter((page) => !page.parentPage);
    },
    fillHeight() {
      // Nested pages sit in a slideover that takes its size from this element.
      return !!this.activePage?.parentPage
        || this.topLevelPages.some((page) => page.containsActivePage && page.fillHeight);
    },
    activePage() {
      return this.pages.find((page) => page.id === this.activePageId);
    },
  },
  watch: {
    activePageId(_id: string, previousId: string) {
      if (this.nextChange === "tab") {
        this.history = [];
      } else if (this.nextChange === "open") {
        this.history.push(previousId);
      }
      this.nextChange = "open";
    },
  },
  methods: {
    openTab(id: string) {
      if (id === this.activePageId) {
        return;
      }
      this.nextChange = "tab";
      this.open(id);
    },
    back() {
      const previousId = this.history.pop() ?? this.activePage.parentPage.id;
      this.nextChange = "back";
      this.open(previousId);
    },
    open(id: string) {
      this.$emit("update:activePageId", id);
    },
    register(page) {
      this.pages.push(page);
    },
    unregister(page) {
      this.pages = this.pages.filter((p) => p !== page);
    },
    clearHistory() {
      this.history = [];
    },
  },
});
</script>

<style lang="scss" scoped>
.config {
  display: flex;
  min-height: 100%;

  // A virtual list needs a fixed height, so it scrolls itself instead of the modal
  &.fill-height {
    height: 100%;
  }
}

.config-nav {
  position: sticky;
  top: 0;
  align-self: flex-start;
  width: 9rem;
  flex-shrink: 0;
}

[role="tablist"] {
  display: flex;
  flex-direction: column;
}

.nav-btn {
  --icon-width: 1.25rem;
  width: 100%;
  justify-content: flex-start;
  padding-left: 0.75rem;
  border-radius: 6px;
  font-weight: normal;
  text-align: left;
  text-transform: none;
  color: var(--text);
  background-color: transparent;
  box-shadow: none;

  &:hover {
    background-color: var(--btn-flat-bg-hover);
  }

  &.active {
    background-color: var(--btn-bg-hover);
  }

  .material-icons {
    width: var(--icon-width);
    font-size: 1.1rem;
    text-align: center;
  }

  .component-icon {
    justify-content: center;
    width: var(--icon-width);

    ::v-deep svg {
      width: 1.1rem;
      height: 1.1rem;
    }
  }

  .no-icon {
    padding-left: calc(var(--icon-width) + var(--btn-gap));
  }
}

.config-content {
  flex-grow: 1;
  height: 100%;
  min-width: 0;
  // Stops the slide-in from adding a horizontal scrollbar
  overflow-x: clip;
  position: relative;
  // Reaches over the modal padding, so a slideover's scrollbar sits at the edge
  margin-right: -1.2rem;

  ::v-deep {
    .config-page:not(.slideover) {
      padding-right: 1.2rem;
    }

    .slideover-footer {
      padding-right: 2.4rem;
    }

    .slideover-header {
      height: 2.6rem;
      padding: 0 0.5rem 0.4rem 0.1rem;

      h2 {
        margin: 0;
        font-size: 1.1rem;
      }
    }

    // The 12px scrollbar sits in its reserved gutter, so content keeps its width
    .slideover-body {
      scrollbar-gutter: stable;
      padding: 0 calc(1.2rem - 12px) 0 0;
    }

    x-progressbar {
      position: absolute;
      top: 0;
      left: 0;
      right: 0;
    }

    .alert {
      margin-inline: 0.5rem;
    }
  }

  ::v-deep .config-page-content {
    height: 100%;
  }

  ::v-deep h3 {
    margin-block: 0.75rem;
    padding-inline: 0.5rem;
    font-size: 1rem;
  }

  ::v-deep p {
    margin-block: 0.5rem;
    padding-inline: 0.5rem;
  }
}
</style>
