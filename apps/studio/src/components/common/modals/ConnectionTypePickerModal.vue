<template>
  <base-modal
    :name="modalName"
    height="32rem"
    @submit="handleSubmit"
    @closed="handleClosed"
  >
    <template #title>
      Select Connection Type
    </template>

    <template #default="{ submit }">
      <div class="toolbar">
        <div class="filter-wrap">
          <input
            class="filter-input"
            type="text"
            placeholder="Search connection types"
            v-model="filter"
            v-hotkey="keymap"
          >
          <x-buttons class="filter-actions">
            <x-button v-if="filter" @click="filter = ''">
              <i class="clear material-icons">cancel</i>
            </x-button>
          </x-buttons>
        </div>
      </div>

      <div class="connection-types" ref="list" v-if="filteredTypes.length">
        <label
          class="connection-type"
          :class="{ selected: value === type.value }"
          v-for="type in filteredTypes"
          :key="type.value"
          :data-testid="`connection-type-${type.value}`"
          @dblclick="submit"
        >
          <input
            type="radio"
            name="connection-type"
            :value="type.value"
            v-model="value"
            @click="type.lockedByLicense && showUpgrade()"
          >
          <database-icon :type="type.value" />
          <span class="name" v-if="type.highlight" v-html="type.highlight" />
          <span class="name" v-else>{{ type.name }}</span>
          <i v-if="type.lockedByLicense" class="material-icons ultimate-icon">
            stars
          </i>
        </label>
      </div>
      <div class="empty-state" v-else>
        No connection types match "{{ filter }}"
      </div>
      <slideover
        ref="upgrade_slideover"
      >
        <upgrade-panel
          :feature-name="selectedType?.name"
          connection
        />
      </slideover>
    </template>

    <template #footer="{ close }">
      <div class="footer-wrapper">
        <div class="actions">
          <button class="btn btn-flat" type="button" @click.prevent="close">
            Cancel
          </button>
          <button
            class="btn btn-primary"
            type="submit"
            data-testid="connection-type-picker-next"
            :disabled="!value || selectedType?.lockedByLicense"
          >
            Next
          </button>
        </div>
      </div>
    </template>
  </base-modal>
</template>

<script lang="ts">
/**
 * How to use this component:

 * @example

 * const type = await this.$promptConnectionType();
 * if (!type) {
 *   log.info("User clicked cancel");
 * } else {
 *   log.info(`User selected ${type}`);
 * }
 */
import Vue from "vue";
import BaseModal from "@/components/common/modals/BaseModal.vue";
import DatabaseIcon from "@/components/common/DatabaseIcon.vue";
import Slideover from "@/components/common/Slideover.vue";
import UpgradePanel from "@/components/upsell/UpgradePanel.vue";
import { AppEvent, RootBinding } from "@/common/AppEvent";
import { ConnectionType, ConnectionTypes } from "@/lib/db/types";
import { isUltimateType } from "@/common/interfaces/IConnection";
import UpgradeAlert from "@/components/upsell/UpgradeAlert.vue";
import { mapGetters } from "vuex";
import { searchItems } from "@/store/modules/SearchModule";

type Type = (typeof ConnectionTypes)[number] & {
  isCommunity: boolean;
  lockedByLicense: boolean;
  /** HTML with the characters that matched the filter in bold */
  highlight?: string;
};

type OpenOptions = {
  onConfirm: (type: ConnectionType) => void;
  onCancel: () => void;
};

export default Vue.extend({
  components: { BaseModal, DatabaseIcon, UpgradeAlert, Slideover, UpgradePanel },
  data() {
    return {
      modalName: "connection-type-picker-modal",
      filter: "",
      value: null as ConnectionType | null,
      openOptions: null as OpenOptions | null,
      confirmedValue: null as ConnectionType | null,
    };
  },
  computed: {
    ...mapGetters(["isCommunity"]),
    rootBindings(): RootBinding[] {
      return [
        { event: AppEvent.openConnectionTypePickerModal, handler: this.open },
      ];
    },
    types(): Type[] {
      return this.$config.defaults.connectionTypes
        .map((type) => ({
          ...type,
          isCommunity: !isUltimateType(type.value),
          lockedByLicense: this.isCommunity && isUltimateType(type.value),
        }))
        .sort((a, b) => Number(b.isCommunity) - Number(a.isCommunity));
    },
    filteredTypes(): Type[] {
      if (!this.filter.trim()) {
        return this.types;
      }
      // Same fuzzy matching as quick search. Names with a word that starts
      // with the term come first ("sql" puts SQLite above MySQL, "red" puts
      // Amazon Redshift near the top), then community types before Ultimate
      // ones, as in the unfiltered list. Array sort is stable, so the fuzzy
      // order holds within each group.
      const term = this.filter.trim().toLowerCase();
      const startsWord = (type: Type) =>
        type.name
          .toLowerCase()
          .split(/\s+/)
          .some((word) => word.startsWith(term));
      const rank = (type: Type) =>
        (startsWord(type) ? 0 : 2) + (type.isCommunity ? 0 : 1);
      return searchItems(
        this.types.map((type) => ({ ...type, title: type.name })),
        this.filter,
        Infinity
      ).sort((a, b) => rank(a) - rank(b));
    },
    selectedType(): Type | undefined {
      return this.types.find((option) => option.value === this.value);
    },
    keymap() {
      // Reuses quick search's bindings (up/down, ctrl+p/ctrl+n, enter) so
      // both lists behave the same. Enter on an unlocked type submits the form.
      return this.$vHotkeyKeymap({
        "quickSearch.selectUp": this.selectUp,
        "quickSearch.selectDown": this.selectDown,
        "quickSearch.open": this.enter,
      });
    },
  },
  watch: {
    filter() {
      // Keep the best match selected so Enter picks it.
      this.value = this.filter.trim()
        ? this.filteredTypes[0]?.value ?? null
        : null;
      this.scrollToSelected();
    },
  },
  methods: {
    open(options: OpenOptions) {
      this.filter = "";
      this.value = null;
      this.openOptions = options;
      this.$modal.show(this.modalName);
    },
    selectUp(event: KeyboardEvent) {
      this.moveSelection(event, -1);
    },
    selectDown(event: KeyboardEvent) {
      this.moveSelection(event, 1);
    },
    moveSelection(event: KeyboardEvent, delta: number) {
      event.preventDefault();
      event.stopPropagation();
      const types = this.filteredTypes;
      if (!types.length) return;
      const current = types.findIndex((type) => type.value === this.value);
      let next: number;
      if (current === -1) {
        next = delta > 0 ? 0 : types.length - 1;
      } else {
        next = (current + delta + types.length) % types.length;
      }
      this.value = types[next].value;
      this.scrollToSelected();
    },
    scrollToSelected() {
      this.$nextTick(() => {
        const el = (this.$refs.list as HTMLElement | undefined)?.querySelector(
          ".connection-type.selected"
        );
        el?.scrollIntoView({ block: "nearest" });
      });
    },
    enter(event: KeyboardEvent) {
      // A locked type disables Next, which stops Enter from submitting the
      // form, so show the upgrade panel here instead.
      if (this.selectedType?.lockedByLicense) {
        event.preventDefault();
        this.showUpgrade();
      }
    },
    showUpgrade() {
      this.$refs.upgrade_slideover.show();
    },
    handleSubmit(_event: Event, close: Function) {
      if (!this.selectedType) {
        return;
      }
      if (this.selectedType.lockedByLicense) {
        this.showUpgrade();
        return;
      }
      this.confirmedValue = this.value;
      close();
    },
    handleClosed() {
      if (this.confirmedValue) {
        this.openOptions?.onConfirm(this.confirmedValue);
        this.confirmedValue = null;
      }
      this.openOptions = null;
    },
  },
  mounted() {
    this.registerHandlers(this.rootBindings);
  },
  beforeDestroy() {
    this.unregisterHandlers(this.rootBindings);
  },
});
</script>

<style lang="scss" scoped>
.toolbar {
  position: sticky;
  top: 0;
  z-index: 1;
  background: var(--panel-bg);
  margin-bottom: 0.75rem;
}

.filter-wrap {
  position: relative;
  display: flex;
  align-items: center;
}

.filter-input {
  flex: 1;
  padding-right: 1.8rem;
}

.filter-actions {
  position: absolute;
  right: 0;

  x-button {
    padding: 0 0.4rem;
    background: transparent;
    box-shadow: none;
    cursor: pointer;
    --trigger-effect: none;

    &:before {
      display: none !important;
    }

    .material-icons {
      font-size: 1rem;
      color: var(--text-muted);
    }
  }
}

.toolbar,
.connection-types {
  margin-right: -0.5rem;
}

.connection-type {
  position: relative;
  display: flex;
  align-items: center;
  width: 100%;
  height: 1.8rem;
  line-height: 1.8rem;
  border-radius: 4px;

  .ultimate-icon {
    font-size: 1rem;
  }

  &:hover,
  &:focus-within {
    background: var(--bg-hover-a);
  }

  &.selected {
    background: var(--bg-a);
  }

  ::v-deep .database-icon {
    display: inline-flex;
    justify-content: center;
    width: 1.25rem;
    font-weight: 700;
    font-size: 1.25rem;
    margin-right: 0.5rem;
  }

  input[type="radio"] {
    position: absolute;
    opacity: 0;
  }
}

.footer-wrapper {
  display: flex;
  flex-direction: column;
  width: 100%;
}

.actions {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: var(--base-modal-footer-gap);
}
</style>
