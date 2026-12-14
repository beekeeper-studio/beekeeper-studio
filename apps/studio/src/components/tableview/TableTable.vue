<template>
  <div
    v-hotkey="keymap"
    class="tabletable tabcontent flex-col"
    :class="{'view-only': !editable}"
  >
    <editor-modal
      ref="editorModal"
      :binary-encoding="$bksConfig.ui.general.binaryEncoding"
      @save="onSaveEditorModal"
    />
    <template v-if="!table && initialized">
      <div class="no-content" />
    </template>
    <template v-else>
      <row-filter-builder
        v-if="table.columns && table.columns.length"
        :columns="table.columns"
        :reactive-filters="tableFilters"
        :raw-filter="rawFilter"
        @input="handleRowFilterBuilderInput"
        @submit="triggerFilter"
      />
      <div
        v-show="isEmpty && !dataLoading"
        class="empty-placeholder"
      >
        No Data
      </div>
      <div
        v-show="dataLoading"
        class="empty-placeholder"
      >
        <loading-spinner :size="20" /> Loading...
      </div>
      <div
        class="table-view-wrapper"
        ref="tableViewWrapper"
        @contextmenu="onTableWrapperContextMenu"
      >
        <div
          ref="table"
          class="spreadsheet-table"
          @keydown="onTableKeydown"
        />
      </div>
      <ColumnFilterModal
        :modal-name="columnFilterModalName"
        :columns-with-filter-and-order="columnsWithFilterAndOrder"
        :has-pending-changes="pendingChangesCount > 0"
        @changed="applyColumnChanges"
      />
    </template>

    <statusbar :mode="statusbarMode" :active="active">
      <div class="truncate statusbar-info">
        <x-button
          @click.prevent="openProperties"
          class="btn btn-flat end"
          title="View Structure"
        >
          Structure <i class="material-icons">north_east</i>
        </x-button>
        <!-- Info -->
        <table-length
          ref="tableLength"
          v-if="!minimalMode"
          :table="table"
          :filters="filters"
        />
        <a
          @click="refreshTable"
          tabindex="0"
          role="button"
          class="btn statusbar-item"
          v-if="lastUpdatedText && !error && !minimalMode"
          :title="'Updated' + ' ' + lastUpdatedText"
        >
          <i class="material-icons">update</i>
          <span>{{ lastUpdatedText }}</span>
        </a>
        <span
          v-if="error"
          class="statusbar-item error"
          :title="error.message"
        >
          <i class="material-icons">error_outline</i>
          <span class="">{{ error.title }}</span>
        </span>
      </div>

      <!-- Pagination -->
      <div
        v-if="!minimalMode"
        class="tabulator-paginator"
      >
        <div class="flex-center flex-middle flex">
          <a
            v-if="(this.page > 1)"
            @click="page = 1"
            v-tooltip="$bksConfigUI.getKeybindingLabel('tableTable.firstPage')"
          ><i
            class="material-icons"
          >first_page</i></a>
          <a
            v-if="(this.page > 1)"
            @click="page = page - 1"
            v-tooltip="$bksConfigUI.getKeybindingLabel('tableTable.previousPage')"
          ><i
            class="material-icons"
          >navigate_before</i></a>
          <input
            type="number"
            v-model="page"
          >
          <a
            v-if="hasNextPage"
            @click="page = page + 1"
            v-tooltip="$bksConfigUI.getKeybindingLabel('tableTable.nextPage')"
          ><i class="material-icons">navigate_next</i></a>
          <a
            v-if="hasNextPage && canJumpToLastPage"
            @click="jumpToLastPage"
            v-tooltip="$bksConfigUI.getKeybindingLabel('tableTable.lastPage')"
          >
            <i class="material-icons">last_page</i>
          </a>
        </div>
      </div>

      <!-- Pending Edits -->
      <div class="col x4 statusbar-actions flex-right">
        <!-- <div v-if="missingPrimaryKey" class="flex flex-right">
          <span class="statusbar-item">
            <i
            class="material-icons text-danger"
            v-tooltip="'Zero (or multiple) primary keys detected, table editing is disabled.'"
            >warning</i>
          </span>
        </div> -->

        <template v-if="pendingChangesCount > 0">
          <x-button
            class="btn btn-flat"
            @click.prevent="discardChanges"
          >
            Reset
          </x-button>
          <x-buttons class="pending-changes">
            <x-button
              class="btn btn-primary btn-badge"
              @click.prevent="saveChanges"
              :disabled="running"
              :title="saveButtonText"
              :class="{'error': !!saveError}"
            >
              <i
                v-if="error"
                class="material-icons "
              >error_outline</i>
              <span
                class="badge"
                v-if="!error"
              ><small>{{ pendingChangesCount }}</small></span>
              <span>Apply</span>
            </x-button>
            <x-button
              v-if="dialect !== 'mongodb'"
              class="btn btn-primary"
              menu
            >
              <i class="material-icons">arrow_drop_down</i>
              <x-menu>
                <x-menuitem :disabled="running" @click.prevent="saveChanges">
                  <x-label>Apply</x-label>
                  <x-shortcut value="Control+S" />
                </x-menuitem>
                <x-menuitem @click.prevent="copyToSql">
                  <x-label>Copy to SQL</x-label>
                  <x-shortcut value="Control+Shift+S" />
                </x-menuitem>
              </x-menu>
            </x-button>
          </x-buttons>
        </template>
        <span
          v-else-if="hiddenColumnCount"
          class="btn hidden-column-count statusbar-item"
          v-tooltip="hiddenColumnMessage"
        >
          <a
            tabindex="0"
            @click.prevent="showColumnFilterModal"
          >
            <i class="material-icons">visibility_off</i>
          </a>
        </span>

        <template v-if="!editable">
          <span
            class="statusbar-item item-notice"
            :title="readOnlyNotice"
          >
            <i class="material-icons-outlined">info</i>
            <span> Editing Disabled</span>
          </span>
        </template>

        <!-- Actions -->
        <visualize-button
          menu-id="tableTable.statusbar"
          :header="visualizeHeader"
          :disabled="isEmpty"
          :conditions="{ explainResult: false }"
          @select="openInPlugin"
        />
        <x-button
          v-tooltip="`Refresh Table (${$bksConfigUI.getKeybindingLabel('general.refresh')})`"
          class="btn btn-flat"
          @click="refreshTable"
        >
          <i class="material-icons">refresh</i>
        </x-button>
        <x-button
          class="btn btn-flat"
          v-tooltip="addRowTooltip"
          :disabled="usedConfig.readOnlyMode"
          @click.prevent="cellAddRow"
        >
          <i class="material-icons">add</i>
        </x-button>
        <x-button
          class="actions-btn btn btn-flat"
        >
          <i class="material-icons">settings</i>
          <i class="material-icons">arrow_drop_down</i>
          <x-menu>
            <x-menuitem
              v-if="isCassandra"
              @click="cassandraAllowFilter = !this.isCassandra"
            >
              <x-label>
                <i class="material-icons">{{ this.isCassandra ? 'check' : 'horizontal_rule' }}</i>
                Allow Filtering
              </x-label>
            </x-menuitem>
            <x-menuitem @click="exportTable" :disabled="dialectData?.disabledFeatures?.exportTable">
              <x-label>Export whole table</x-label>
            </x-menuitem>

            <x-menuitem @click="exportFiltered" :disabled="dialectData?.disabledFeatures?.exportTable">
              <x-label>Export filtered view</x-label>
            </x-menuitem>
            <x-menuitem @click="showColumnFilterModal">
              <x-label>Hide columns ({{ hiddenColumnCount }})</x-label>
            </x-menuitem>
            <x-menuitem @click="importTab" :disabled="dialectData?.disabledFeatures?.importFromFile || usedConfig.readOnlyMode">
              <x-label>
                Import from file
                <i
                  v-if="$store.getters.isCommunity"
                  class="material-icons menu-icon"
                >stars</i>
              </x-label>
            </x-menuitem>
            <x-menuitem @click="openQueryTab">
              <x-label>Copy view to SQL</x-label>
            </x-menuitem>
          </x-menu>
        </x-button>
      </div>
    </statusbar>

    <portal to="modals">
      <modal
        class="vue-dialog beekeeper-modal"
        :name="`discard-changes-modal-${tab.id}`"
      >
        <div v-kbd-trap="true">
          <div class="dialog-content">
            <div class="dialog-c-title">
              Confirmation
            </div>
            <div class="modal-form">
              Sorting or Filtering will discard {{ pendingChangesCount }} pending change(s) to <b>{{ table.name }}</b>.
              Are you sure?
            </div>
          </div>
          <div class="vue-dialog-buttons">
            <button
              class="btn btn-flat"
              type="button"
              @click.prevent="$modal.hide(`discard-changes-modal-${tab.id}`)"
            >
              Cancel
            </button>
            <button
              class="btn btn-primary"
              type="button"
              @click.prevent="forceFilter"
              autofocus
            >
              I'm Sure
            </button>
          </div>
        </div>
      </modal>
    </portal>
  </div>
</template>

<style>
.item-notice > span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.material-icons.menu-icon {
  margin-left: 10px !important;
}
</style>

<script lang="ts">
import Vue from 'vue'
import { ColumnComponent, CellComponent, RangeComponent, RowComponent } from 'tabulator-tables'
import type { GetResultParams, SelectRangeParams } from '@/lib/utility/RendererMethods'
import data_converter from "../../mixins/data_converter";
import DataMutators from '../../mixins/data_mutators'
import { FkLinkMixin } from '@/mixins/fk_click'
import Statusbar from '../common/StatusBar.vue'
import RowFilterBuilder from './RowFilterBuilder.vue'
import ColumnFilterModal from './ColumnFilterModal.vue'
import EditorModal from './EditorModal.vue'
import LoadingSpinner from "@/components/common/loading/LoadingSpinner.vue"
import rawLog from '@bksLogger'
import _ from 'lodash'
import TimeAgo from 'javascript-time-ago'
import {AppEvent} from '../../common/AppEvent';
import { vueEditor } from '@shared/lib/tabulator/helpers';
import NullableInputEditorVue from '@shared/components/tabulator/NullableInputEditor.vue'
import TableLength from '@/components/common/TableLength.vue'
import { mapActions, mapGetters, mapState } from 'vuex';
import { TableUpdate, TableUpdateResult, ExtendedTableColumn } from '@/lib/db/models';
import { dialectFor, formatOptionsFor, TableKey } from '@shared/lib/dialects/models'
import { normalizeFilters, safeSqlFormat, createTableFilter, isNumericDataType, isDateDataType, rowHeaderField, joinFilters } from '@/common/utils'
import { TableFilter } from '@/lib/db/models';
import { LanguageData } from '../../lib/editor/languageData'
import { escapeHtml, FormatterParams } from '@shared/lib/tabulator';
import { pasteRange, readClipboardRows, copyActionsMenu, pasteActionsMenu, commonColumnMenu, createMenuItem, resizeAllColumnsToFixedWidth, resizeAllColumnsToFitContent, resizeAllColumnsToFitContentAction } from '@/lib/menu/tableMenu';
import { selectedCells, tabulatorForTableData } from "@/common/tabulator";
import { TransportTabulatorPersistence } from "@/common/transport/TransportTabulatorPersistence";
import { getFilters, setFilters, getRawFilter, setRawFilter } from "@/common/transport/TransportOpenTab"
import { ExpandablePath, parseRowDataForJsonViewer } from '@/lib/data/jsonViewer'
import { stringToTypedArray, removeUnsortableColumnsFromSortBy } from "@/common/utils";
import { UpdateOptions } from "@/lib/data/jsonViewer";
import VisualizeButton from "@/components/plugins/VisualizeButton.vue";
import type { GridStatusbarPayload } from "@/services/plugin/web/MenuParams";
import type { ContextItem } from "@/plugins/BeekeeperPlugin";

const log = rawLog.scope('TableTable')

let draftFilters: TableFilter[] | string | null;

const nullComponent = {
  getComponent: () => {}
};

export default Vue.extend({
  components: { Statusbar, ColumnFilterModal, TableLength, RowFilterBuilder, EditorModal, LoadingSpinner, VisualizeButton },
  mixins: [data_converter, DataMutators, FkLinkMixin],
  props: ["active", 'tab', 'table'],
  data() {
    return {
      addedCol: false,
      selectedCellCount: 0,
      filters: [],
      tableFilters: [createTableFilter(this.table.columns?.[0]?.columnName)],
      /** A raw condition set on the tab from outside, eg by the CLI, for the filter builder to show. */
      rawFilter: null,
      /** The last value this table wrote to tab.filters. */
      ownTabFilters: null,
      headerFilter: true,
      columnsSet: false,
      tabulator: null,
      loading: false,
      dataLoading: false,
      hasNextPage: false,

      // table data
      data: null, // array of data
      preLoadScrollPosition: null,
      columnWidths: null,
      //
      response: null,
      rawTableKeys: [],
      primaryKeys: null,
      pendingChanges: {
        inserts: [],
        updates: [],
        deletes: []
      },
      paginationStates: [null], // used for pagination that is not based on offsets. Null is always the starter one because that means "just bring back em back from the beginning"
      queryError: null,
      saveError: null,
      timeAgo: new TimeAgo('en-US'),
      lastUpdated: null,
      lastUpdatedText: null,
      // @ts-expect-error Fix typings
      interval: setInterval(this.setlastUpdatedText, 10000),

      forceRedraw: false,
      rawPage: 1,
      initialized: false,
      internalColumnPrefix: "__beekeeper_internal_",
      internalIndexColumn: "__beekeeper_internal_index",
      selectedRowIndex: null,

      /** This is true when we switch to minimal mode while TableTable is not active */
      enabledMinimalModeWhileInactive: false,

      selectedRow: null,
      selectedRowPosition: -1,
      selectedRowData: {},
      expandablePaths: [],

      // App.db row holding tabulator's column persistence.
      // Loaded by loadPersistence() and read synchronously by persistenceReader.
      persistenceRow: null as { id?: number; data: string } | null,
      running: false
    };
  },
  computed: {
    ...mapState(['tables', 'tablesInitialLoaded', 'usedConfig', 'database', 'workspaceId', 'connectionType', 'connection']),
    ...mapGetters(['dialectData', 'dialect', 'minimalMode']),
    ...mapGetters('popupMenu', ['getExtraPopupMenu']),
    canJumpToLastPage() {
      const dbType = this.connectionType === 'postgresql' ? 'postgres' : this.connectionType;
      return this.$bksConfig.db[dbType].allowSkipToLastPage;
    },
    limit() {
      return this.$bksConfig.ui.tableTable.pageSize
    },
    isEmpty() {
      return _.isEmpty(this.data);
    },
    visualizeHeader() {
      return this.selectedCellCount > 0
        ? `Open ${this.$pluralize('cell', this.selectedCellCount, true)} in`
        : `Open ${this.table.name} in`
    },
    isCassandra() {
      return ['cassandra', 'scylladb'].includes(this.connectionType)
    },
    queryDialect() {
      return this.dialectData?.queryDialectOverride ?? this.dialect;
    },
    columnsWithFilterAndOrder() {
      if (!this.tabulator || !this.table) return []
      const cols = this.tabulator.getColumns()
      const columnNames = this.table.columns.map((c) => c.columnName)
      const typeOf = (f) => this.table.columns.find((c) => c.columnName === f)?.dataType
      return cols
        .filter((c) => columnNames.includes(c.getField()))
        .map((c, idx) => ({
        name: c.getField(),
        dataType: typeOf(c.getField()),
        filter: c.isVisible(),
        order: idx
      }))
    },

    page: {
      set(nu) {
        const newPage = Number(nu)
        if (_.isNaN(newPage) || newPage < 1) return
        this.rawPage = newPage
      },
      get() {
        return this.rawPage
      }
    },
    error() {
      return this.saveError ? this.saveError : this.queryError
    },
    saveButtonText() {
      const result = []
      if (this.saveError) {
        result.push(`${this.saveError.title} -`)
      }
      result.push(`${this.pendingChangesCount} pending changes`)
      return result.join(" ")
    },
    keymap() {
      if (!this.active) return {}
      return this.$vHotkeyKeymap({
        'general.refresh': this.refreshTable.bind(this),
        'general.addRow': this.cellAddRow.bind(this),
        'general.save': this.saveChanges.bind(this),
        'general.openInSqlEditor': this.copyToSql.bind(this),
        'general.copySelection': this.copySelection.bind(this),
        'general.pasteSelection': this.pasteSelection.bind(this),
        'general.cloneSelection': this.cloneSelection.bind(this),
        'general.deleteSelection': this.deleteTableSelection.bind(this),
        'tableTable.pasteAsNewRows': this.pasteAsNewRowsShortcut.bind(this),
        'tableTable.nullSelection': this.nullTableSelection.bind(this),
        'tableTable.nextPage': this.navigatePage.bind(this, 'next'),
        'tableTable.lastPage': this.navigatePage.bind(this, 'last'),
        'tableTable.previousPage': this.navigatePage.bind(this, 'prev'),
        'tableTable.firstPage': this.navigatePage.bind(this, 'first'),
        'tableTable.openEditorModal': this.openEditorMenuByShortcut.bind(this),
      })
    },

    tableHolder() {
      return this.$el.querySelector('.tabulator-tableholder')
    },
    allColumnsSelected() {
      return this.columnsWithFilterAndOrder.every((column) => column.filter)
    },
    hiddenColumnCount() {
      return this.columnsWithFilterAndOrder.filter((c) => !c.filter).length
    },
    hiddenColumnMessage() {
      return `${this.$pluralize('column', this.hiddenColumnCount, true)} hidden`
    },
    pendingChangesCount() {
      return this.pendingChanges.inserts.length
             + this.pendingChanges.updates.length
             + this.pendingChanges.deletes.length
    },
    hasPendingChanges() {
      return this.pendingChangesCount > 0
    },
    hasPendingInserts() {
      return this.pendingChanges.inserts.length > 0
    },
    hasPendingUpdates() {
      return this.pendingChanges.updates.length > 0
    },
    hasPendingDeletes() {
      return this.pendingChanges.deletes.length > 0
    },
    editable() {
      return !this.usedConfig.readOnlyMode &&
        this.primaryKeys?.length &&
        this.table.entityType === 'table' &&
        !this.dialectData.disabledFeatures?.tableTable
    },
    addRowTooltip() {
      return this.usedConfig.readOnlyMode ?
        "Read Only Mode is enabled for this connection. Cannot add rows." :
        `Add row (${this.$bksConfigUI.getKeybindingLabel("general.addRow")})`;
    },
    readOnlyNotice() {
      if (this.usedConfig.readOnlyMode) {
        return "Read Only Mode is enabled for this connection. Editing is disabled."
      }
      return this.dialectData.notices?.tableTable ||
        "Tables without a primary key column only support inserts. Editing of existing records is disabled."
    },
    // it's a table, but there's no primary key
    missingPrimaryKey() {
      return this.table.entityType === 'table' && !this.primaryKeys?.length
    },
    statusbarMode() {
      if (this.queryError) return 'failure'
      if (this.pendingChangesCount) return 'editing'
      return null
    },
    tableKeys() {
      const result = {}
      this.rawTableKeys.forEach((item) => {
        if (item.isComposite) {
          item.fromColumn.forEach((col) => {
            if (!result[col]) result[col] = [];
            result[col].push(item)
          })
        } else {
          if (!result[item.fromColumn]) result[item.fromColumn] = [];
          result[item.fromColumn].push(item);
        }
      })
      return result
    },
    // we can use this to track if column names have been updated and we need
    // to refresh
    tableColumnNames() {
      return this.table?.columns?.map((c) => c.columnName).join("-") || []
    },
    rendererMethods() {
      return [
        {
          method: "tableTable/{tabId}/getData",
          values: { tabId: this.tab.id },
          handler: this.getData,
        },
        {
          method: "tableTable/{tabId}/selectRange",
          values: { tabId: this.tab.id },
          handler: this.selectRange,
        },
      ]
    },
    tableColumns() {
      if (!this.table) return []

      const results = this.table.columns.map(column => this.createColumnFromProps(column));

      // add internal index column
      const result = {
        title: this.internalIndexColumn,
        field: this.internalIndexColumn,
        maxWidth: this.$bksConfig.ui.tableTable.maxColumnWidth,
        maxInitialWidth: this.$bksConfig.ui.tableTable.maxInitialWidth,
        editable: false,
        cellEditCancelled: cell => cell.getRow().normalizeHeight(),
        formatter: this.cellFormatter,
        visible: false,
        clipboard: false,
        print: false,
        download: false
      }
      results.push(result)

      return results
    },

    tableId() {
      // the id for a tabulator table
      if (!this.usedConfig.id) return null;
      return `workspace-${this.workspaceId}.connection-${this.usedConfig.id}.db-${this.database || 'none'}.schema-${this.table.schema || 'none'}.table-${this.table.name}`
    },
    initialSort() {
      // FIXME: Don't specify an initial sort order
      // because it can slow down some databases.
      // However - some databases require an 'order by' for limit, so needs some
      // integration tests first.
      if (!this.table?.columns?.length) {
        return [];
      }

      if (this.dialectData.disabledFeatures?.initialSort) {
        return [];
      }

      return [{ column: this.table.columns[0].columnName, dir: "asc" }];
    },
    shouldInitialize() {
      return this.tablesInitialLoaded && this.active && !this.initialized
    },
    columnFilterModalName() {
      return `column-filter-modal-${this.tableId}`
    },
    openColumnFilterMenuItem() {
      return {
        label: createMenuItem("Open Column Filter"),
        action: this.showColumnFilterModal,
      }
    },
    rootBindings() {
      return [
        { event: AppEvent.switchedTab, handler: this.handleSwitchedTab },
      ]
    },
    /** This tells which fields have been modified */
    selectedRowDataSigns() {
      const signs = {}
      for (const pendingUpdate of this.pendingChanges.updates) {
        if (pendingUpdate.rowIndex === this.selectedRowPosition) {
          signs[pendingUpdate.column] = "changed"
        }
      }
      return signs
    },
    editablePaths() {
      if (!this.table.columns || !this.editable) return []

      const paths = []
      for (const column of this.table.columns) {
        const isPrimaryKey = this.isPrimaryKey(column.columnName);
        // Allow primary key editing for dialects that don't have read-only primary keys (e.g., Redis key renaming)
        const canEditPrimaryKeys = this.dialectData.disabledFeatures?.readOnlyPrimaryKeys === true;

        if((isPrimaryKey && !canEditPrimaryKeys) || this.isForeignKey(column.columnName) || this.isGeneratedColumn(column.columnName)) {
          continue
        }
        paths.push(column.columnName)
      }
      return paths
    },
  },

  watch: {
    filters() {
      this.tabulator?.setData()
    },
    "tab.filters"(value: string | null) {
      // Only react to filters set from outside this table, eg by the CLI
      if (value === this.ownTabFilters) return
      if (this.initialized && this.active) this.syncFiltersFromTab()
    },
    allColumnsSelected() {
      this.resetPendingChanges()
    },
    shouldInitialize() {
      if (this.shouldInitialize) {
        this.initialize()
      }
    },
    page: _.debounce(function () {
      this.tabulator.setPage(this.page || 1)
    }, 500),
    active() {
      if (!this.tabulator) return;
      if (this.active) {
        this.tabulator.restoreRedraw()
        if (this.forceRedraw) {
          this.forceRedraw = false
          this.$nextTick(() => {
            this.tabulator.redraw(true)
          })
        } else {
          // Commenting this because it can cause the column widths to reset
          // this.$nextTick(() => this.tabulator.redraw())
        }

        // If the filters in this.tab have changed, reapply them. We probably
        // clicked a foreign key cell from other tab.
        this.syncFiltersFromTab()

        if (this.enabledMinimalModeWhileInactive) {
          this.enabledMinimalModeWhileInactive = false
          resizeAllColumnsToFitContentAction(this.tabulator)
        }

        // $nextTick doesn't work here
        setTimeout(() => {
          this.tabulator.modules.selectRange.restoreFocus()
        })
      } else {
        this.tabulator.blockRedraw()
      }
    },
    async tableColumnNames() {
      if (!this.tabulator) return;

      if (!this.active) this.forceRedraw = true;
      const layout = this.tabulator.getColumnLayout();
      await this.tabulator.setColumns(this.tableColumns)
      this.tabulator.setColumnLayout(layout);
      await this.refreshTable();
    },
    async lastUpdated() {
      this.setlastUpdatedText()
      const primaryFilter: TableFilter | false = _.isArray(this.filters) &&
        this.filters.find((filter: TableFilter) => this.isPrimaryKey(filter.field));
      let result = 'all'
      if (this.primaryKeys?.length && primaryFilter && primaryFilter.value) {
        log.info("setting scope", primaryFilter.value)
        result = _.truncate(primaryFilter.value.toString())
      } else if (_.isString(this.filters)) {
        result = 'custom'
      }
      this.tab.titleScope = result
      await this.$store.dispatch('tabs/save', this.tab)
    },
    pendingChangesCount() {
      this.$set(this.tab, 'unsavedChanges', this.pendingChangesCount > 0)
    },
    minimalMode() {
      // Auto resize the columns when the tab is active (not hidden in the DOM)
      // so tabulator can do it correctly.
      if (this.tabulator && this.active) {
        resizeAllColumnsToFitContentAction(this.tabulator)
      }

      // If the tab is not active, we can auto resize later when it's active
      if (!this.active) {
        this.enabledMinimalModeWhileInactive = this.minimalMode
      }
    },
  },
  beforeDestroy() {
    this.handleTabInactive()
    if(this.interval) clearInterval(this.interval)
    if (this.tabulator) {
      this.tabulator.destroy()
    }
    this.unregisterHandlers(this.rootBindings)
  },
  async mounted() {
    this.$set(this.tab, 'unsavedChanges', this.pendingChangesCount > 0)
    if (this.shouldInitialize) {
      await this.$nextTick()
      await this.initialize()
    }
    if (this.active) {
      this.handleTabActive()
    }
    this.registerHandlers(this.rootBindings)
  },
  methods: {
    ...mapActions('tableLengths', {
      invalidateTableLength: 'invalidate',
      setCachedTableLength: 'setCount',
    }),
    onTableWrapperContextMenu(e: MouseEvent) {
      const target = e.target as HTMLElement;
      // Do not show custom menu if click is on a row, header, row header, or corner.
      // Tabulator handles its own context menus for those elements.
      if (target.closest('.tabulator-row, .tabulator-header, .tabulator-row-header, .tabulator-corner')) {
        return;
      }

      // Prevent default browser context menu on the empty space.
      e.preventDefault();

      // Define context menu options for the empty space.
      // We add an option to insert a new row to improve user experience.
      const menuOptions = [
        {
          name: "Add row",
          shortcut: this.$bksConfig.getKeybindings("context-menu", "general.addRow"),
          handler: () => this.cellAddRow(),
          disabled: !this.editable
        }
      ];

      // Open the global Beekeeper context menu component.
      // @ts-ignore
      this.$bks.openMenu({
        event: e,
        options: menuOptions
      });
    },
    updateTab() {
      this.$emit('update-tab', this.tab)
    },
    async loadPersistence() {
      if (!this.tableId) {
        return;
      }

      try {
        const row: TransportTabulatorPersistence = await this.$util.send(
          "appdb/tabulatorPersistence/findOneBy",
          { options: { persistenceID: this.tableId, type: "columns" } }
        );
        this.persistenceRow = row ? { id: row.id, data: row.data } : null;
      } catch (e) {
        log.warn("tabulator persistence load failed", e);
        this.persistenceRow = null;
      }
    },
    persistenceReader(id: string, type: string) {
      if (this.persistenceRow) {
        try {
          return JSON.parse(this.persistenceRow.data);
        } catch (e) {
          log.error(e);
          return false;
        }
      }
      // Fall back to Tabulator's old localStorage location #4160
      try {
        // This is the id that tabulator uses for persistence
        const itemId = `${id}-${type}`
        const raw = localStorage.getItem(itemId);
        return raw ? JSON.parse(raw) : false;
      } catch (e) {
        log.error(e);
        return false;
      }
    },
    async persistenceWriter(_id: string, type: string, data: unknown) {
      if (!this.tableId) {
        return;
      }

      const serialized = JSON.stringify(data);
      if (serialized === this.persistenceRow?.data) return;

      const existingId = this.persistenceRow?.id;
      this.persistenceRow = { id: existingId, data: serialized };
      try {
        const saved = await this.$util.send("appdb/tabulatorPersistence/save", {
          obj: {
            id: existingId,
            persistenceID: this.tableId,
            type,
            data: serialized,
          },
        });
        if (saved) {
          this.persistenceRow.id = saved.id;
        }
      } catch (e) {
        log.warn("tabulator persistence save failed", e)
      }
    },
    shownFields(): string[] {
      return this.tabulator.getColumns()
        .filter((column) => column.isVisible())
        .map((column) => column.getField())
        .filter((field) => field !== rowHeaderField && field !== this.internalIndexColumn)
    },
    /** The rows shown, or only the cells selected in them. */
    getData({ selected }: GetResultParams) {
      if (!this.tabulator) return { ranges: [] }
      if (selected) {
        return { ranges: this.selectedRanges() }
      }
      const fields = this.shownFields()
      const rows = this.tabulator.getData().map((row) => fields.map((field) => row[field]))
      return { ranges: [{ columns: fields, rows }] }
    },
    selectedRanges() {
      const shown = this.shownFields()
      return this.tabulator.getRanges().map((range: RangeComponent) => {
        const fields = range.getColumns()
          .map((column) => column.getField())
          .filter((field) => shown.includes(field))
        return {
          columns: fields,
          rows: range.getData().map((row) => fields.map((field) => row[field])),
        }
      }).filter((range) => range.columns.length && range.rows.length)
    },
    /** Selects the rows and columns, in place of the current selection. */
    selectRange({ fromRow, toRow, columns }: SelectRangeParams) {
      const fields = this.shownFields()
      for (const column of columns ?? []) {
        if (!fields.includes(column)) {
          throw new Error(`No column "${column}" in the table.`)
        }
      }
      const selectedFields = columns ?? fields
      const rows = this.tabulator.getRows()
      if (fromRow < 1 || toRow > rows.length || fromRow > toRow) {
        throw new Error(`Rows ${fromRow}:${toRow} are outside the ${rows.length} rows shown.`)
      }
      const ranges = this.tabulator.getRanges()
      for (const range of ranges.slice(1)) {
        range.remove()
      }
      ranges[0].setBounds(
        rows[fromRow - 1].getCell(selectedFields[0]),
        rows[toRow - 1].getCell(_.last(selectedFields)),
      )
      return { ranges: this.selectedRanges() }
    },
    createColumnFromProps(column) {
      // 1. add a column for a real column
      // if a FK, add another column with the link
      // to the FK table.
      const cellMenu = (keyDatas?: any[]) => {
        return (_e, cell: CellComponent) => {
          const ranges = cell.getTable().getRanges()
          const range = _.last(ranges)
          const menu = [
            this.viewAsJsonMenuItem(ranges),
            { separator: true },
            this.openEditorMenu(cell),
            this.setAsNullMenuItem(ranges),
            { separator: true },
            this.quickFilterMenuItem(cell),
              ...copyActionsMenu({
                tabulator: cell.getTable(),
                table: this.table.name,
                schema: this.table.schema,
                escapeString: this.dialectData?.escapeString,
              }),
            { separator: true },
            ...pasteActionsMenu(range, this.editable ? () => this.handlePasteAsNewRows() : undefined),
            { separator: true },
            ...this.rowActionsMenu(ranges),
            ...this.getExtraPopupMenu('tableTable.cell', { transform: "tabulator" }),
          ]

          if (keyDatas?.length > 0) {
            keyDatas.forEach(keyData => {
              // For composite foreign keys, show all related columns
              const displayTarget = keyData.isComposite ?
                `${keyData.toTable} (${keyData.toColumn.join(', ')})` :
                `${keyData.toTable} (${keyData.toColumn})`;

              menu.push({
                label: createMenuItem(`Go to ${displayTarget}`),
                action: (_e, cell) => this.fkClick(keyData, cell)
              })
            })
          }

          return menu
        }
      }

      const columnMenu = (_e, column: ColumnComponent) => {
        const ranges = column.getTable().getRanges();
        let hideColumnLabel = `Hide ${column.getDefinition().title}`

        if (hideColumnLabel.length > 33) {
          hideColumnLabel = hideColumnLabel.slice(0, 30) + '...'
        }

        return [
          this.setAsNullMenuItem(ranges),
          { separator: true },
          ...copyActionsMenu({
            tabulator: column.getTable(),
            table: this.table.name,
            schema: this.table.schema,
            escapeString: this.dialectData?.escapeString,
          }),
          { separator: true },
          ...commonColumnMenu,
          { separator: true },
          {
            label: createMenuItem(hideColumnLabel),
            action: () => this.hideColumnByField(column.getField()),
          },
          {
            label: createMenuItem(`Reset layout`),
            action: () => column.getTable().setColumnLayout(this.tableColumns),
          },
          this.openColumnFilterMenuItem,
          ...this.getExtraPopupMenu('tableTable.columnHeader', { transform: "tabulator" }),
        ]
      }

      const { disallowedSortColumns = [] } = this.dialectData
      const keyDatas: any[] = Object.entries(this.tableKeys).filter((entry) => entry[0] === column.columnName);
      // this needs fixing
      // currently it doesn't fetch the right result if you update the PK
      // because it uses the PK to fetch the result.
      const slimDataType = this.slimDataType(column.dataType)
      const editorType = this.editorType(column.dataType)
      const useVerticalNavigation = editorType === 'textarea'
      const isPK = this.primaryKeys?.length && this.isPrimaryKey(column.columnName)
      const hasKeyDatas = keyDatas && keyDatas.length > 0
      const columnWidth = this.table.columns.length > 30 ?
        this.defaultColumnWidth(slimDataType, this.$bksConfig.ui.tableTable.defaultColumnWidth) :
        undefined;

      let headerTooltip = escapeHtml(`${column.generated ? '[Generated] ' : ''}${column.columnName} ${column.dataType}`)
      if (hasKeyDatas) {
        const keyData = keyDatas[0][1];
        if (keyData.length === 1) {
          // Handle composite keys
          if (keyData[0].isComposite) {
            // Format as: toTable (column1, column2)
            const compositeColumns = keyData[0].toColumn.join(', ');
            headerTooltip += escapeHtml(` -> ${keyData[0].toTable}(${compositeColumns})`)
          } else {
            // Regular single-column foreign key
            headerTooltip += escapeHtml(` -> ${keyData[0].toTable}(${keyData[0].toColumn})`)
          }
        } else {
          // Multiple foreign keys for the same column
          headerTooltip += escapeHtml(` -> ${keyData.map(item => {
            if (item.isComposite) {
              // Format composite key
              const compositeColumns = item.toColumn.join(', ');
              return `${item.toTable}(${compositeColumns})`;
            } else {
              // Format regular key
              return `${item.toTable}(${item.toColumn})`;
            }
          }).join(', ').replace(/\), (?![\s\S]*\), )/, '), or ')}`)
        }
      } else if (isPK) {
        headerTooltip += ' [Primary Key]'
      }

      let cssClass = 'hide-header-menu-icon';
      if (isPK) {
        cssClass += ' primary-key';
      } else if (hasKeyDatas) {
        cssClass += ' foreign-key';
      }

      if (isNumericDataType(column.dataType) || isDateDataType(column.dataType)) {
        cssClass += ' text-right'
      }

      if (column.generated) {
        cssClass += ' generated-column';
      }

      // if column has a comment, add it to the tooltip
      if (column.comment) {
        headerTooltip += `<br/> ${escapeHtml(column.comment)}`
      }

      const formatterParams: FormatterParams = {
        fk: hasKeyDatas && keyDatas[0][1],
        fkOnClick: hasKeyDatas && ((_e, cell) => this.fkClick(keyDatas[0][1].find((k) => !k.isComposite) ?? keyDatas[0][1][0], cell)),
        isPK: isPK,
        binaryEncoding: this.$bksConfig.ui.general.binaryEncoding,
        bksType: this.$bksConfig.ui.tableTable.dataTypeColors ? column.bksField?.bksType : undefined,
      }

      const result = {
        title: column.columnName,
        field: column.columnName,
        titleFormatter: this.headerFormatter,
        titleFormatterParams: {
          columnName: column.columnName,
          dataType: column.dataType,
          generated: column.generated,
        },
        mutatorData: this.resolveTabulatorMutator(column.dataType, dialectFor(this.connectionType)),
        dataType: column.dataType,
        minWidth: this.$bksConfig.ui.tableTable.minColumnWidth,
        width: columnWidth,
        maxWidth: this.$bksConfig.ui.tableTable.maxColumnWidth,
        maxInitialWidth: this.$bksConfig.ui.tableTable.maxInitialWidth,
        resizable: 'header',
        cssClass,
        editable: this.cellEditCheck,
        headerSort: !this.dialectData.disabledFeatures.headerSort && !disallowedSortColumns.includes(column.dataType?.toLowerCase()),
        editor: editorType,
        tooltip: this.cellTooltip,
        contextMenu: cellMenu(hasKeyDatas ? keyDatas[0][1] : undefined),
        headerContextMenu: columnMenu,
        headerMenu: columnMenu,
        headerTooltip: headerTooltip,
        cellEditCancelled: (cell) => cell.getRow().normalizeHeight(),
        formatter: this.cellFormatter,
        formatterParams,
        editorParams: {
          // textarea params
          enterSubmit: true,
          shiftEnterSubmit: true,
          altEnterNewLine: true,
          ctrlEnterNewLine: true,
          metaEnterNewLine: true,

          verticalNavigation: useVerticalNavigation ? 'editor' : undefined,
          dataType: column.dataType,
          search: true,
          allowEmpty: true,
          preserveObject: column.array,
          onPreserveObjectFail: (value: unknown) => {
            log.error('Failed to preserve object for', value)
            return true
          },
          typeHint: column.dataType?.toLowerCase(),
          bksField: column.bksField,
          binaryEncoding: this.$bksConfig.ui.general.binaryEncoding,
        },
      }

      if (column.dataType && /^(bool|boolean)$/i.test(column.dataType)) {
        const values = [
          { label: 'false', value: this.dialectData.boolean?.false ?? false },
          { label: 'true', value: this.dialectData.boolean?.true ?? true },
        ]
        if (column.nullable) values.push({ label: '(NULL)', value: null })
        result.editorParams['values'] = values
      } else if (column.enumValues?.length) {
        result.editor = 'list'
        const values = column.enumValues.map((v) => ({ label: v, value: v }))
        if (column.nullable) values.push({ label: '(NULL)', value: null })
        result.editorParams['values'] = values
      }
      return result;
    },
    handleTab(e: KeyboardEvent) {
      // do nothing?
      log.debug('tab pressed')

    },
    onTableKeydown(e: KeyboardEvent) {
      // Avoid conflicts with v-hotkey. For example, pressing shift+enter
      // triggers cell editor submit and editor modal.
      if (e.target instanceof HTMLInputElement
        || e.target instanceof HTMLTextAreaElement) {
        e.stopPropagation();
      }
    },
    isFocusingEditableElement() {
      const el = document.activeElement
      if (!el) return false
      const tag = (el as HTMLElement).tagName.toLowerCase()
      return tag === 'input' || tag === 'textarea' || (el as HTMLElement).getAttribute('contenteditable') === 'true'
    },
    async navigatePage (dir: 'next' | 'prev' | 'first' | 'last') {
      const focusingTable = this.tabulator.element.contains(document.activeElement)
      if (!focusingTable && !this.isFocusingEditableElement()) {
        if (dir === 'next') {
          this.page++
        } else if (dir === 'prev') {
          this.page--
        } else if (dir === 'first') {
          this.page = 1
        } else if (dir === 'last') {
          await this.jumpToLastPage()
        }
      }
    },
    copySelection() {
      if (!this.focusingTable()) return
      this.tabulator.copyRanges({ type: 'plain' })
    },
    async pasteSelection() {
      if (!this.focusingTable() || !this.editable) return
      await pasteRange(_.last(this.tabulator.getRanges()))
      this.tabulator.modules.selectRange.restoreFocus()
    },
    async pasteAsNewRowsShortcut() {
      // Keyboard path is scoped to the focused grid, so it never reaches the
      // wrong-tab noty (that's reserved for the menu item).
      if (!this.focusingTable() || !this.editable) return
      await this.handlePasteAsNewRows()
    },
    deleteTableSelection(_e: Event, range?: RangeComponent) {
      if (!this.focusingTable() || !this.editable) return
      const selectedRows = this.getSelectedRows()
      const rows = selectedRows.length > 0 ? selectedRows : (range ? range.getRows() : [])
      this.addRowsToPendingDeletes(rows);
    },
    nullTableSelection() {
      // Backspace on a selected range nulls the cells (same as "Set as NULL").
      // Guarded by focusingTable so it doesn't fire while editing a cell.
      if (!this.focusingTable() || !this.editable) return
      this.setRangesNull(this.tabulator.getRanges())
    },
    headerFormatter(_cell, formatterParams) {
      const { columnName, dataType } = formatterParams
      return `
        <span class="title">
          ${escapeHtml(columnName)}
          <span class="column-data-type">${escapeHtml(dataType)}</span>
        </span>`
    },
    maybeScrollAndSetWidths() {
      if (this.columnWidths) {
        try {
          this.tabulator.blockRedraw()
          this.columnWidths.forEach(({ field, width}) => {
            const col = this.tabulator.getColumn(field)
            if (col) col.setWidth(width)
          })
          this.columnWidths = null
        } catch (ex) {
          console.error("error setting widths", ex)
        } finally {
          this.tabulator.restoreRedraw()
        }
      }
      if (this.preLoadScrollPosition) {
        this.tableHolder.scrollLeft = this.preLoadScrollPosition
        this.preLoadScrollPosition = null
      }
    },
    async close() {
      this.$root.$emit(AppEvent.closeTab)
    },
    isPrimaryKey(column) {
      return this.primaryKeys?.includes(column);
    },
    isForeignKey(column: string) {
      const keyDatas: any[] = Object.entries(this.tableKeys).filter((entry) => entry[0] === column);
      return keyDatas && keyDatas.length > 0
    },
    isGeneratedColumn(columnName: string) {
      const column: ExtendedTableColumn = this.table.columns.find((col: ExtendedTableColumn) => col.columnName === columnName);
      return column && column.generated;
    },
    async initialize() {
      this.initialized = true
      this.resetPendingChanges()
      await this.$store.dispatch('updateTableColumns', this.table)
      await this.getTableKeys();
      await this.loadPersistence();

      this.tabulator = tabulatorForTableData(this.$refs.table, {
        table: this.table.name,
        schema: this.table.schema,
        persistenceID: this.tableId,
        persistenceReaderFunc: this.persistenceReader,
        persistenceWriterFunc: this.persistenceWriter,
        rowHeader: {
          // @ts-ignore
          contextMenu: (_e, cell: CellComponent) => {
            const ranges = cell.getTable().getRanges();
            return [
              this.viewAsJsonMenuItem(ranges),
              { separator: true },
              this.setAsNullMenuItem(ranges),
              { separator: true },
              ...copyActionsMenu({
                tabulator: cell.getTable(),
                table: this.table.name,
                schema: this.table.schema,
              }),
              { separator: true },
              ...this.rowActionsMenu(ranges),
              ...this.getExtraPopupMenu('tableTable.rowHeader', { transform: "tabulator" }),
            ]
          },
          headerContextMenu: () => {
            const ranges = this.tabulator.getRanges();
            return [
              this.setAsNullMenuItem(ranges),
              { separator: true },
              ...copyActionsMenu({
                tabulator: this.tabulator,
                table: this.table.name,
                schema: this.table.schema,
                escapeString: this.dialectData?.escapeString,
              }),
              { separator: true },
              resizeAllColumnsToFitContent,
              resizeAllColumnsToFixedWidth,
              this.openColumnFilterMenuItem,
              ...this.getExtraPopupMenu('tableTable.corner', { transform: "tabulator" }),
            ]
          },
        },
        columns: this.tableColumns,
        ajaxURL: "http://fake",
        sortMode: 'remote',
        filterMode: 'remote',
        dataLoaderError: `<span style="display:inline-block">Error loading data, see error below</span>`,
        pagination: true,
        paginationMode: 'remote',
        paginationSize: this.limit,
        paginationElement: this.$refs.paginationArea,
        paginationButtonCount: 0,
        initialSort: this.initialSort,
        initialFilter: this.initialFilters ?? [{}],

        // callbacks
        ajaxRequestFunc: this.dataFetch,
        index: this.internalIndexColumn,
        keybindings: {
          scrollToEnd: false,
          scrollToStart: false,
          scrollPageUp: false,
          scrollPageDown: false
        },
        onRangeChange: this.handleRangeChange,
        onSelectedCellsChange: (cells) => { this.selectedCellCount = cells },
      });
      this.tabulator.on('cellEdited', this.cellEdited)
      this.tabulator.on("rangeEdited", (range) => {
        range.getModifiedCells().forEach((cell) => this.cellEdited(cell));
        this.tabulator.modules.selectRange.restoreFocus()
      });
      this.tabulator.on('dataProcessed', this.maybeScrollAndSetWidths)
      this.tabulator.on('tableBuilt', () => {
        this.tabulator.modules.selectRange.restoreFocus()
      })
      this.tabulator.on('historyUndo', (action, component, data) => {
        if (action === "cellEdit") {
          this.cellEdited(component);
        } else if (action === "rangeEdit") {
          component.getCells().flat().forEach((cell: CellComponent) => this.cellEdited(cell));
        } else if (action === "queuePendingDelete") {
          this.removeRowsFromPendingDeletes(data);
        }
      })
      this.tabulator.on('historyRedo', (action, component, data) => {
        if (action === "cellEdit") {
          this.cellEdited(component);
        } else if (action === "rangeEdit") {
          component.getCells().flat().forEach((cell: CellComponent) => this.cellEdited(cell));
        } else if (action === "queuePendingDelete") {
          this.addRowsToPendingDeletes(data)
        }
      })

      this.tableFilters = getFilters(this.tab) || [createTableFilter(this.table.columns?.[0]?.columnName)]
      const rawFilter = getRawFilter(this.tab)
      if (rawFilter) {
        this.rawFilter = rawFilter
        this.filters = rawFilter
      } else {
        this.filters = normalizeFilters(this.tableFilters || [])
      }
    },
    /** Opens the JSON sidebar on the selected row. Leads the cell and row menus. */
    viewAsJsonMenuItem(ranges: RangeComponent[]) {
      return {
        label: createMenuItem(
          'View as JSON',
          this.$bksConfig.getKeybindings('context-menu', 'general.jsonViewerSidebar'),
          { icon: 'data_object' }
        ),
        action: () => {
          this.trigger(AppEvent.selectSecondarySidebarTab, 'json-viewer')
          this.trigger(AppEvent.toggleSecondarySidebar, true)
          this.updateJsonViewer({ range: _.last(ranges) })
        },
      }
    },
    rowActionsMenu(ranges: RangeComponent[]) {
      const selectedRowsCount = this.getSelectedRows().length
      let rowRangeLabel = "";
      if (selectedRowsCount === 1) {
        rowRangeLabel = "row";
      } else if (ranges.length === 1) {
        const top = ranges[0].getTopEdge() + 1;
        const bottom = ranges[0].getBottomEdge() + 1;
        rowRangeLabel = `rows ${top} - ${bottom}`;
      } else {
        rowRangeLabel = `${selectedRowsCount} selected rows`;
      }
      return [
        {
          label: createMenuItem(
            "Add row",
            this.$bksConfig.getKeybindings("context-menu", "general.addRow"),
          ),
          action: this.cellAddRow.bind(this),
          disabled: !this.editable,
        },
        {
          label: createMenuItem(`Clone ${rowRangeLabel}`, "Control+D"),
          action: this.cellCloneRow.bind(this),
          disabled: !this.editable,
        },
        {
          label: createMenuItem(
            `Delete ${rowRangeLabel}`,
            this.$bksConfig.getKeybindings("context-menu", "general.deleteSelection"),
          ),
          action: () => {
            this.tabulator.rowManager.element.focus()
            this.deleteTableSelection(undefined)
          },
          disabled: !this.editable,
        },
      ]
    },
    nullableCellsInRanges(ranges: RangeComponent[]): CellComponent[] {
      // cellEditCheck allows PKs on newly-inserted rows but blocks PKs on
      // existing rows and generated/read-only cells.
      return ranges
        .flatMap((range) => range.getCells().flat())
        .filter((cell) => this.cellEditCheck(cell));
    },
    setRangesNull(ranges: RangeComponent[]) {
      this.nullableCellsInRanges(ranges).forEach((cell) => cell.setValue(null));
    },
    setAsNullMenuItem(ranges: RangeComponent[]) {
      return {
        label: createMenuItem("Set as NULL"),
        action: () => this.setRangesNull(ranges),
        disabled: this.nullableCellsInRanges(ranges).length === 0,
      }
    },
    isEditorMenuDisabled (cell: CellComponent) {
      if (this.isPrimaryKey(cell.getField())) return true
      return !this.editable && !this.insertionCellCheck(cell)
    },
    getActionValue(cell: CellComponent, s: string) {
      const clickedValue = cell.getValue();
      switch(s) {
        case 'in':
        case 'not in': {
          const ranges = cell.getRanges();
          const selectedCells = ranges.flatMap(range => range.getCells().flat());
          const selectedValues = selectedCells
            .filter(c => c.getField() === cell.getField())
            .map(c => c.getValue())
            .filter(v => v !== null && v !== undefined);
          return selectedValues.length > 0 ? selectedValues : [clickedValue];
        }

        case 'like':
          return `%${clickedValue}%`;

        default:
          return clickedValue;
      }
    },
    quickFilterMenuItem(cell: CellComponent) {
      const symbols = [
        '=', '!=', '<', '<=', '>', '>=', 'in', 'not in', 'like'
      ]
      return {
        label: createMenuItem("Quick Filter", "", { ultimate: this.$store.getters.isCommunity }),
        disabled: _.isNil(cell.getValue()),
        menu: symbols.map((s) => {
          return {
            label: createMenuItem(`${cell.getField()} ${s} value`),
            disabled: this.$store.getters.isCommunity,
            action: async (_e, cell: CellComponent) => {
              const newFilter = [{
                field: cell.getField(),
                type: s,
                value: this.getActionValue(cell, s)
              }]
              this.tableFilters = newFilter
              this.triggerFilter(this.tableFilters)
            }
          }
        })
      }
    },
    openCellEditorModal(cell: CellComponent, isReadOnly: boolean) {
      const eventParams = { cell, isReadOnly };
      this.$refs.editorModal.openModal(cell.getValue(), undefined, eventParams)
    },

    openEditorMenuByShortcut(e: KeyboardEvent) {
      // Only when the key was pressed inside the grid. Shift+Enter is a
      // newline elsewhere (filter inputs, plugin prompts, whose iframes
      // forward their key events to the document).
      if (!this.tabulator?.element.contains(e.target as Node)) return
      const range: RangeComponent = _.last(this.tabulator.getRanges())
      const cell = range.getCells().flat()[0];
      // FIXME maybe we can avoid calling child methods directly like this?
      // it should be done by calling an event using this.$modal.show(modalName)
      // or this.$trigger(AppEvent.something) if possible
      this.openCellEditorModal(cell, this.isEditorMenuDisabled(cell))
    },
    openEditorMenu(cell: CellComponent) {
      const isReadOnly = this.isEditorMenuDisabled(cell);
      return {
        label: createMenuItem(isReadOnly? "View in modal" : "Edit in modal", "Shift + Enter"),
        action: () => {
          this.openCellEditorModal(cell, isReadOnly)
        }
      }
    },
    onSaveEditorModal(content: string, _l: LanguageData, cell: CellComponent){
      const column = this.table.columns.find((col) => col.columnName === cell.getField());
      const isBinary = column?.bksField?.bksType === 'BINARY' || _.isTypedArray(cell.getValue());

      let value = content;
      if (isBinary) {
        value = stringToTypedArray(content)
      }

      cell.setValue(value)
    },
    openProperties() {
      this.$root.$emit(AppEvent.openTableProperties, { table: this.table })
    },
    buildPendingDeletes() {
      return this.pendingChanges.deletes.map((update) => {
        return _.omit(update, ['row'])
      });
    },
    buildPendingUpdates() {
      return this.pendingChanges.updates.map((update) => {
        return _.omit(update, ['key', 'oldValue', 'cell', 'rowIndex'])
      });
    },
    buildPendingInserts() {
      if (!this.table) return
      const inserts = this.pendingChanges.inserts.map((item) => {
        const columnNames = this.table.columns.filter((c) => !c.generated)
        const rowData = item.row.getData()
        const result = {}
        columnNames.forEach(({ columnName, dataType }) => {
          const d = rowData[columnName]
          if (this.isPrimaryKey(columnName) && (!d && d != 0)) {
            // do nothing
          } else {
            result[columnName] = d
            // HACK (azmi): we should handle this from backend with tests instead
            // _.isObject guard: if it's already a string don't stringify it (would double-encode)
            if (this.dialect === 'postgresql' && dataType === 'jsonb' && _.isObject(d)) {
              result[columnName] = JSON.stringify(d)
            }
          }
        })
        return {
          table: this.table.name,
          schema: this.table.schema,
          dataset: this.dialectData.requireDataset ? this.database: null,
          data: [result]
        }
      })
      return inserts
    },
    /**
     * Converts a TableUpdateResult to data that is consumed by Tabulator.updateData
     */
    convertUpdateResult(result: TableUpdateResult) {
      return result.map((row: Record<string, any>) => {
        const internalIndex = this.primaryKeys.map((k: string) => row[k]).join(",");
        return { ...row, [this.internalIndexColumn]: internalIndex };
      });
    },
    defaultColumnWidth(slimType, defaultValue) {
      const chunkyTypes = ['json', 'jsonb', 'blob', 'text', '_text', 'tsvector', 'clob']
      if (chunkyTypes.includes(slimType)) return this.$bksConfig.ui.tableTable.largeFieldWidth
      return defaultValue
    },
    slimDataType(dt) {
      if (!dt) return null
      if(dt === 'bit(1)') return dt
      return dt.split("(")[0]
    },
    editorType(dt) {
      const ne = vueEditor(NullableInputEditorVue)

      // FIXME: Enable once the datetime picker behaves itself
      // when in the table
      // if (helpers.isDateTime(dt)) {
      //   return vueEditor(DateTimePickerEditorVue)
      // }

      switch (dt?.toLowerCase() ?? '') {
        case 'text':
        case 'json':
        case 'jsonb':
        case 'tsvector':
          return 'textarea'
        case 'bool':
        case 'boolean':
          return 'list'
        default: return ne
      }
    },
    cellEditCheck(cell: CellComponent) {
      if (this.isGeneratedColumn(cell.getField())) return false;

      if (this.insertionCellCheck(cell)) return true;

      // check this first because it is easy
      if (!this.editable) return false

      const pendingInsert = _.find(this.pendingChanges.inserts, { row: cell.getRow() })

      if (pendingInsert) {
        return true
      }

      const rowData = cell.getRow().getData()
      const primaryKeys = Object.keys(rowData).filter((k) => this.isPrimaryKey(k))
        .map((key) => ({
          column: key,
          value: rowData[key]
        }))
      const pendingDelete = _.find(this.pendingChanges.deletes, (item) => _.isEqual(item.primaryKeys, primaryKeys))

      const isPrimaryKey = this.isPrimaryKey(cell.getField());
      // i know, the logic is a bit awkward (disable the disabling of editing the primary keys)
      const canEditPrimaryKeys = this.dialectData.disabledFeatures?.readOnlyPrimaryKeys === true;
      return this.editable && (!isPrimaryKey || canEditPrimaryKeys) && !pendingDelete;
    },
    insertionCellCheck(cell: CellComponent) {
      const pendingInsert = _.find(this.pendingChanges.inserts, { row: cell.getRow() });
      return pendingInsert
        ? this.table.entityType === 'table' && !this.dialectData.disabledFeatures?.tableTable
        : false;
    },
    cellEdited(cell) {
      const pkCells = cell.getRow().getCells().filter(c => this.isPrimaryKey(c.getField()))

      // some number fields were being converted to strings so were triggered the cellEdited event because tabulator probably `===` stuff
      // If the cell value does fall into this, we don't want anything edited.
      if (cell.getOldValue() == cell.getValue()) {
        return
      }

      if (!pkCells) {
        this.$noty.error("Can't edit column -- couldn't figure out primary key")
        // cell.setValue(cell.getOldValue())
        cell.restoreOldValue()
        return
      }

      // reflect changes in the detail view
      if (this.selectedRow === cell.getRow() || this.positionRowOf(cell.getRow()) === this.selectedRowPosition) {
        cell.getRow().invalidateForeignCache(cell.getField())
        this.updateJsonViewer({ row: cell.getRow() })
      }

      // Dont handle cell edit if made on a pending insert
      const pendingInsert = _.find(this.pendingChanges.inserts, { row: cell.getRow() })
      if (pendingInsert) {
        pendingInsert.data = pendingInsert.row.getData()
        return
      }

      const column = this.table.columns.find(c => c.columnName === cell.getField())
      const pkValues = pkCells.map((cell) => cell.getValue()).join('-')
      const key = `${pkValues}-${cell.getField()}`

      cell.getElement().classList.add('edited')
      const currentEdit = _.find(this.pendingChanges.updates, { key: key })

      if (typeof currentEdit?.oldValue === 'undefined' && cell.getValue() === null) {
        // don't do anything because of an issue found when trying to set to null, undefined == null so was getting rid of the need to make a change\
      } else if (currentEdit?.oldValue == cell.getValue()) {
        this.$set(this.pendingChanges, 'updates', _.without(this.pendingChanges.updates, currentEdit))
        cell.getElement().classList.remove('edited')
        this.updateJsonViewer()
        return
      }

      const primaryKeys = pkCells.map((pkCell) => {
        return {
          column: pkCell.getField(),
          // Use old value if this primary key cell is the one being edited, otherwise current value
          // This is for redis key renaming to work
          value: pkCell === cell ? pkCell.getOldValue() : pkCell.getValue()
        }
      })
      if (currentEdit) {
        currentEdit.value = cell.getValue()
      } else {
        const payload: TableUpdate & { key: string, oldValue: any, cell: any, rowIndex: number } = {
          key: key,
          table: this.table.name,
          schema: this.table.schema,
          dataset: this.dialectData.requireDataset ? this.database: null,
          column: cell.getField(),
          columnType: column ? column.dataType : undefined,
          columnObject: column,
          primaryKeys,
          oldValue: cell.getOldValue(),
          cell: cell,
          value: cell.getValue(0),
          rowIndex: this.positionRowOf(cell.getRow())
        }
        // remove existing pending updates with identical pKey-column combo
        let pendingUpdates = _.reject(this.pendingChanges.updates, { 'key': payload.key })
        pendingUpdates.push(payload)
        this.$set(this.pendingChanges, 'updates', pendingUpdates)
        this.updateJsonViewer()
      }
    },
    cloneSelection(range?: RangeComponent) {
      if (!this.editable) return;
      const rows = range && range.getRows ? range.getRows() : this.getSelectedRows()
      rows.forEach((row) => {
        const data = { ...row.getData() }
        const dataParsed = Object.keys(data).reduce((acc, d) => {
          if (!this.primaryKeys?.includes(d)) {
            acc[d] = data[d]
          }
          return acc
        }, {})

        this.tabulator.addRow(dataParsed, true).then(row => {
          this.addRowToPendingInserts(row)
          this.tabulator.scrollToRow(row, 'center', true)
        })

      })
    },
    cellCloneRow(_e, cell: CellComponent) {
      this.cloneSelection()
    },
    cellAddCol(_e, field) {
      if (this.dialectData.disabledFeatures?.tableTable) {
        return;
      }

      if (!field) {
        this.$root.$emit(AppEvent.openAddFieldModal);
        return;
      }

      this.tabulator.addColumn(this.createColumnFromProps({ columnName: field.fieldName, dataType: field.typeHint }), false).then((col) => {
        this.tabulator.scrollToColumn(col, "middle", true)
        this.addedCol = true;
      })
    },
    cellAddRow() {
      if (!this.editable) {
        return;
      }

      this.tabulator.addRow({}, true).then(row => {
        this.addRowToPendingInserts(row)
        this.tabulator.scrollToRow(row, 'center', true)
        this.updateJsonViewer({ row })
      })
    },
    async handlePasteAsNewRows() {
      if (!this.editable) {
        this.$noty.error("Paste as new rows isn't available for read-only tables")
        return
      }

      const parsed = await readClipboardRows()
      if (!parsed) return

      // Map clipboard values positionally onto the visible data columns
      const columns = this.tabulator
        .getColumns()
        .filter((col) => col.isVisible() && col.getField() !== rowHeaderField)

      const rows = parsed
        .filter((row) => row.some((value) => value !== ''))
        .map((row) =>
          row.reduce((acc, value, idx) => {
            const col = columns[idx]
            if (col) acc[col.getField()] = value
            return acc
          }, {})
        )

      if (rows.length === 0) return

      const added = await this.tabulator.addData(rows, true)
      added.forEach((row) => this.addRowToPendingInserts(row))

      // New rows are added to the top, so scroll there to reveal them
      const topRow = this.tabulator.getRows()[0]
      if (topRow) this.tabulator.scrollToRow(topRow, 'top', false)
    },
    getSelectedRows() {
      const ranges: RangeComponent[] = this.tabulator.getRanges()
      const unfilteredRows = ranges.flatMap((range) => range.getRows())
      return _.uniqBy(unfilteredRows, (row) => row.getPosition())
    },
    addRowToPendingInserts(row) {
      row.getElement().classList.add('inserted')

      const payload = {
        table: this.table.name,
        row: row,
        schema: this.table.schema,
        pkColumn: this.primaryKeys
      }

      this.pendingChanges.inserts.push(payload)
    },
    addRowsToPendingDeletes(rows: RowComponent[]) {
      if (_.isEmpty(this.primaryKeys)) {
        this.$noty.error("Can't delete row -- couldn't figure out primary key")
        return
      }

      if (this.hasPendingInserts) {
        const matchingInserts = this.pendingChanges.inserts.filter((insert) => rows.includes(insert.row))
        if (matchingInserts.length > 0) {
          this.$set(this.pendingChanges, 'inserts', this.pendingChanges.inserts.filter((insert) => !rows.includes(insert.row)))
          matchingInserts.forEach((insert) => insert.row.delete())
          rows = _.without(rows, ...matchingInserts.map((insert) => insert.row));
          // TODO (@day): will have to add this to the history module as well
        }
      }

      const discardedUpdates = []
      const payloads = []

      rows.forEach((row) => {
        const primaryKeys = []

        this.primaryKeys.forEach((pk: string) => {
          const cell = row.getCell(pk)
          // @ts-ignore
          const isBinary = cell.getColumn().getDefinition().dataType.toUpperCase().includes('BINARY')
          let value = cell.getValue();
          if (isBinary) {
            try {
              value = stringToTypedArray(value, "hex")
            } catch (e) {
              log.error(`Error converting ${value} to typed array. Skipping...`, e)
            }
          }
          primaryKeys.push({
            column: cell.getField(),
            value,
          })
        })

        const payload = {
          table: this.table.name,
          row,
          schema: this.table.schema,
          dataset: this.dialectData.requireDataset ? this.database: null,
          primaryKeys,
        }

        payloads.push(payload)

        const matchingPrimaryKeys =  (update) => _.isEqual(update.primaryKeys, payload.primaryKeys)

        const filteredUpdates = _.filter(this.pendingChanges.updates, matchingPrimaryKeys)
        discardedUpdates.push(...filteredUpdates)



        row.getElement().classList.add('deleted')

        if (!_.find(this.pendingChanges.deletes, matchingPrimaryKeys)) {
          this.pendingChanges.deletes.push(payload)
        }
      })

      // remove pending updates for the row marked for deletion
      discardedUpdates.forEach(update => this.discardColumnUpdate(update))
      // TODO (@day): we will also probably need to add this to the history somehow?? maybe it already is?

      this.$set(this.pendingChanges, 'updates', _.without(this.pendingChanges.updates, discardedUpdates))

      // the component doesn't really matter, tabulator just throws if you don't pass one
      this.tabulator.modules.history.action('queuePendingDelete', nullComponent, rows)

      if (this.selectedRow && (rows.includes(this.selectedRow) || this.selectedRow.getElement()?.classList?.contains('deleted'))) {
        this.selectedRow = null
        this.selectedRowPosition = null
        this.selectedRowData = {}
        this.selectedRowIndex = null
        this.expandablePaths = []
        this.updateJsonViewerSidebar()
      }
    },
    removeRowsFromPendingDeletes(rows: RowComponent[]) {
      rows.forEach((row) => {
        row.getElement().classList.remove('deleted')
      });

      const newDeletes = this.pendingChanges.deletes.filter((del) => !rows.includes(del.row));

      this.$set(this.pendingChanges, 'deletes', newDeletes);
    },
    resetPendingChanges() {
      if (this.tabulator) {
        this.tabulator.modules.history.clear();
      }
      this.pendingChanges = {
        inserts: [],
        updates: [],
        deletes: []
      }
      this.$set(this.tab, 'unsavedChanges', false)
    },
    async copyToSql() {
      this.saveError = null

      try {
        const changes = {
          inserts: this.buildPendingInserts(),
          updates: this.buildPendingUpdates(),
          deletes: this.buildPendingDeletes()
        }
        const sql = await this.connection.applyChangesSql(changes);
        const formatted = safeSqlFormat(sql, formatOptionsFor(this.queryDialect))
        this.$root.$emit(AppEvent.newTab, formatted)
      } catch(ex) {
        console.error(ex);
        this.pendingChanges.updates.forEach(edit => {
            edit.cell.getElement().classList.add('edit-error')
        })

        this.pendingChanges.inserts.forEach(insert => {
          insert.row.getElement().classList.add('edit-error')
        })

        this.saveError = {
          title: ex.message,
          message: ex.message,
          ex
        }
        this.$noty.error(ex.message)

        return
      } finally {
        if (!this.active)
          this.forceRedraw = true
      }
    },
    async saveChanges() {
        this.saveError = null

        // guard to make sure we don't do anything in readonly mode
        if (!this.editable && !this.running) return;

        let replaceData = false
        this.running = true;
        this.tab.isRunning = true;
        this.updateTab();

        try {
          const payload = {
            inserts: this.buildPendingInserts(),
            updates: this.buildPendingUpdates(),
            deletes: this.buildPendingDeletes()
          }

          const result = await this.connection.applyChanges(payload);
          const updateIncludedPK = this.pendingChanges.updates.find(e => e.column === e.pkColumn)
          const rowCountChanged = this.hasPendingInserts || this.hasPendingDeletes

          if (updateIncludedPK || rowCountChanged || this.addedCol) {
            replaceData = true
            this.addedCol = false;
          } else if (this.hasPendingUpdates) {
            this.tabulator.clearCellEdited()
            this.tabulator.updateData(this.convertUpdateResult(result))
            this.pendingChanges.updates.forEach(edit => {
              edit.cell.getElement().classList.remove('edited')
              edit.cell.getElement().classList.add('edit-success')
              setTimeout(() => {
                if (edit.cell.getElement()) {
                  edit.cell.getElement().classList.remove('edit-success')
                }
              }, 1000)
            })
          }

          if (replaceData) {
            const niceChanges = this.$pluralize('change', this.pendingChangesCount, true);
            this.$noty.success(`${niceChanges} successfully applied`)
            this.selectedRow = null
            this.selectedRowPosition = null
            this.selectedRowData = {}
            this.selectedRowIndex = null
            this.expandablePaths = []
            this.tabulator.replaceData()
          }

          this.resetPendingChanges()

          if (rowCountChanged) {
            await this.invalidateTableLength(this.table)
            if (this.$bksConfig?.ui?.tableTable?.autoFetchRowCount) {
              (this.$refs.tableLength as any)?.maybeAutoFetch?.()
            }
          }


        } catch (ex) {
          this.pendingChanges.updates.forEach(edit => {
              edit.cell.getElement().classList.add('edit-error')
          })


          this.pendingChanges.inserts.forEach(insert => {
            insert.row.getElement().classList.add('edit-error')
          })

          this.saveError = {
            title: ex.message,
            message: ex.message,
            ex
          }
          this.$noty.error(ex.message)

          return
        } finally {
          this.updateJsonViewerSidebar()
          this.running = false;
          this.tab.isRunning = false;
          this.updateTab();
          if (!this.active) {
            this.forceRedraw = true
          }
        }
    },
    discardChanges() {
      this.saveError = null
      this.addedCol = false

      if (this.selectedRow && this.pendingChanges.inserts.some(insert => insert.row === this.selectedRow)) {
        this.selectedRow = null
        this.selectedRowPosition = null
        this.selectedRowData = {}
        this.selectedRowIndex = null
        this.expandablePaths = []
      }

      this.pendingChanges.inserts.forEach(insert => this.tabulator.deleteRow(insert.row))

      this.pendingChanges.updates.forEach(edit => this.discardColumnUpdate(edit))

      this.pendingChanges.deletes.forEach(pendingDelete => {
        pendingDelete.row.getElement().classList.remove('deleted')
      })

      this.resetPendingChanges()
    },
    discardColumnUpdate(pendingUpdate) {
      pendingUpdate.cell.setValue(pendingUpdate.oldValue)
      pendingUpdate.cell.getElement().classList.remove('edited')
      pendingUpdate.cell.getElement().classList.remove('edit-error')
    },
    importTab() {
      this.trigger(AppEvent.beginImport, { table: this.table })
    },
    openQueryTab() {
      const page = this.tabulator.getPage();
      const orderBy = [
        _.pick(this.tabulator.getSorters()[0], ["field", "dir"]),
      ];
      const limit = this.tabulator.getPageSize() ?? this.limit;
      const offset = (this.tabulator.getPage() - 1) * limit;
      // column hiding and reordering are front-end only, so bake the
      // displayed columns into the generated query
      const visibleColumns = this.columnsWithFilterAndOrder
        .filter((c) => c.filter)
        .map((c) => c.name);
      const selects = visibleColumns.length ? visibleColumns : ["*"];

      // like if you change a filter
      if (page && page !== this.page) {
        this.page = page;
      }

      this.connection.selectTopSql(
        this.table.name,
        offset,
        limit,
        orderBy,
        this.filters,
        this.table.schema,
        selects
      ).then((query: string) => {
        const formatted = safeSqlFormat(query, formatOptionsFor(this.queryDialect));
        this.$root.$emit(AppEvent.newTab, formatted);
      }).catch((e: unknown) => {
        log.error("Error opening query tab:", e);
        this.$noty.error("Unable to open query tab. See dev console for details.");
      });
    },
    showColumnFilterModal() {
      this.$modal.show(this.columnFilterModalName)
    },
    triggerFilter(filters: TableFilter[] | string | null) {
      if (this.pendingChangesCount > 0) {
        draftFilters = filters
        this.$modal.show(`discard-changes-modal-${this.tab.id}`)
        return;
      }
      this.filters = filters
      // Builder filters are kept by handleRowFilterBuilderInput; keep a raw one too.
      if (_.isString(filters) && filters !== getRawFilter(this.tab)) {
        setRawFilter(this.tab, filters)
        this.ownTabFilters = this.tab.filters
        this.debouncedSaveTab(this.tab)
      }
    },
    /** Applies the filters kept on the tab when something else changed them. */
    syncFiltersFromTab() {
      const rawFilter = getRawFilter(this.tab)
      if (rawFilter) {
        if (this.filters !== rawFilter) {
          this.rawFilter = rawFilter
          this.triggerFilter(rawFilter)
        }
        return
      }
      if (!_.isEqual(getFilters(this.tab), this.tableFilters)) {
        this.tableFilters = getFilters(this.tab)
        this.triggerFilter(this.tableFilters)
      }
    },
    dataFetch(_url, _config, params) {
      this.dataLoading = true
      // this conforms to the Tabulator API
      // for ajax requests. Except we're just calling the database.
      // we're using paging so requires page info
      const { usesOffsetPagination, disallowedSortColumns = [] } = this.dialectData
      log.info("fetch params", params)
      let offset = 0;
      let limit = this.limit;
      let orderBy = null;
      let filters = this.filters

      if (params.sort) {
        orderBy = removeUnsortableColumnsFromSortBy(params.sort,  this.table.columns, disallowedSortColumns)
      }

      if (params.size) {
        limit = params.size
      }

      // if (usesOffsetPagination) then use pages otherwise hit the pageState array
      if (params.page) {
        offset = usesOffsetPagination ? (params.page - 1) * limit : this.paginationStates[params.page - 1];
      }

      // like if you change a filter
      if (params.page && params.page !== this.page) {
        this.page = params.page
        this.paginationStates = [null]
      }

      log.info("filters", filters)

      const result = new Promise((resolve, reject) => {
        (async () => {
          try {
            // lets just make column selection a front-end only thing
            const selects = ['*']
            const response = await this.connection.selectTop(
              this.table.name,
              offset,
              this.limit + 1, // +1 to check if there is a next page
              orderBy,
              filters,
              this.table.schema,
              selects
            );

            // TODO(@day): it has come to my attention that the below comment does not properly explain my confusion, where is this allowFilter business coming from and WHY
            // the fuck is this??
            //const response = await this.connection.selectTop(
            //  this.table.name,
            //  offset,
            //  this.limit,
            //  orderBy,
            //  filters,
            //  this.table.schema,
            //  selects,
            //  // FIXME: This should be added to all clients, not just cassandra (cassandra needs ALLOW FILTERING to do filtering because of performance)
            //  { allowFilter: this.isCassandra }
            //);

            this.hasNextPage = response.result.length > this.limit

            if (this.hasNextPage) {
              response.result.pop()
            }
            this.data = response.result
            this.dataLoading = false

            if (_.xor(response.fields, this.table.columns.map(c => c.columnName)).length > 0) {
              log.debug('table has changed, updating')
              await this.$store.dispatch('updateTableColumns', this.table)
            }

            const r = response.result;
            this.response = response

            if (!usesOffsetPagination && response.pageState && !this.paginationStates.includes(response.pageState)) {
              this.paginationStates = [...this.paginationStates, response.pageState]
            }

            this.resetPendingChanges()
            this.clearQueryError()

            // fill internal index column with primary keys
            r.forEach(row => {
              const primaryValues = this.primaryKeys.map(key => row[key]);
              row[this.internalIndexColumn] = primaryValues.join(",");
            });

            const data = this.dataToTableData({ rows: r }, this.tableColumns, offset);
            this.data = Object.freeze(data)
            this.lastUpdated = Date.now()
            this.preLoadScrollPosition = this.tableHolder.scrollLeft
            this.columnWidths = this.tabulator.getColumns().map((c) => {
              return { field: c.getField(), width: c.getWidth()}
            })
            // Removed getTableKeys() call here to fix 5-10 second performance regression
            // Keys are now fetched only on initialization and explicit refresh (issue #3775)
            resolve({
              last_page: 1,
              data
            });
          } catch (error) {
            console.error("data fetch error", error)
            this.queryError = {
              title: error.message,
              message: error.message
            }
            this.$nextTick(() => {
              this.tabulator.clearData()
            })
            reject(error.message);
            this.dataLoading = false
          } finally {
            if (!this.active) {
              this.forceRedraw = true
            }
          }
        })();
      });
      return result;
    },
    setlastUpdatedText() {
      if (!this.lastUpdated) return null
      this.lastUpdatedText = this.timeAgo.format(this.lastUpdated)
    },
    setQueryError(title, message) {
      this.queryError = {
        title: title,
        message: message
      }
    },
    clearQueryError() {
      this.queryError = null
    },
    async jumpToLastPage() {
      try {
        let totalRows: number

        if (Array.isArray(this.filters) && this.filters.length > 0) {
          const allFilters: string[] = []
          for (const filter of this.filters) {
            allFilters.push(await this.connection.getQueryForFilter(filter))
          }
          const count = await this.connection.getFilteredDataCount(
            this.table.name,
            this.table.schema,
            joinFilters(allFilters, this.filters)
          )
          totalRows = Number(count) || 0
        } else if (_.isString(this.filters) && this.filters) {
          const count = await this.connection.getFilteredDataCount(
            this.table.name,
            this.table.schema,
            this.filters
          )
          totalRows = Number(count) || 0
        } else {
          totalRows = await this.connection.getTableLength(this.table.name, this.table.schema)
          await this.setCachedTableLength({ table: this.table, count: totalRows })
        }

        const lastPage = Math.max(1, Math.ceil(totalRows / this.limit))
        this.page = lastPage
      } catch (error) {
        console.error("Error jumping to the last page:", error);
      }
    },
    async getTableKeys() {
      this.rawTableKeys = await this.connection.getTableKeys(this.table.name, this.table.schema);
      const rawPrimaryKeys = await this.connection.getPrimaryKeys(this.table.name, this.table.schema);
      this.primaryKeys = rawPrimaryKeys.map((key) => key.columnName);
    },
    async refreshTable() {
      if (!this.tabulator) return;

      log.debug('refreshing table')
      const page = this.tabulator.getPage()

      // Re-fetch table keys on explicit refresh to pick up schema changes (issue #3775)
      await this.getTableKeys()
      // Re-fetch column metadata on explicit refresh so renames show up without
      // reopening the connection (issue #4567). No-ops when columns are unchanged.
      await this.$store.dispatch('updateTableColumns', this.table)
      await this.invalidateTableLength(this.table)

      await this.tabulator.replaceData()
      const layout = this.tabulator.getColumnLayout();
      await this.tabulator.setColumns(this.tableColumns)
      this.tabulator.setColumnLayout(layout);
      this.tabulator.setPage(page)
      if (!this.active) this.forceRedraw = true
      if (this.$bksConfig?.ui?.tableTable?.autoFetchRowCount) {
        (this.$refs.tableLength as any)?.maybeAutoFetch?.()
      }
    },
    positionRowOf(row: RowComponent) {
      return (this.limit * (this.page - 1)) + (row.getPosition() || 0)
    },
    updateJsonViewer(options: { range?: RangeComponent, row?: RowComponent } = {}) {
      const range = options.range ?? this.tabulator.getRanges()[0]
      const row = options.row ?? range?.getRows?.()?.[0]
      if (!row || row.getElement()?.classList?.contains('deleted')) {
        this.selectedRow = null
        this.selectedRowPosition = null
        this.selectedRowData = {}
        this.selectedRowIndex = null
        this.expandablePaths = []
        this.updateJsonViewerSidebar()
        return
      }
      const position = this.positionRowOf(row)
      const data = row.getData("withForeignData")
      const cachedExpandablePaths = row.getExpandablePaths ? row.getExpandablePaths() : []
      this.selectedRow = row

      // Clean the data first
      let cleanedData = this.$bks.cleanData(data, this.tableColumns)

      this.selectedRowPosition = position
      this.selectedRowIndex = this.primaryKeys?.map((key: string) => data[key]).join(',');
      this.selectedRowData = parseRowDataForJsonViewer(cleanedData, this.tableColumns)
      this.expandablePaths = this.rawTableKeys
        .filter((key) => !row.hasForeignData || !row.hasForeignData([key.fromColumn]))
        .map((key) => ({
          path: [key.fromColumn],
          tableKey: key,
        }))
      this.expandablePaths.push(...(cachedExpandablePaths || []))
      this.updateJsonViewerSidebar()
    },
    updateJsonViewerSidebar() {
      const updatedData: UpdateOptions = {
        dataId: this.selectedRowIndex || (this.selectedRowPosition !== null ? String(this.selectedRowPosition) : -1),
        value: this.selectedRowData,
        expandablePaths: this.expandablePaths,
        signs: this.selectedRowDataSigns,
        editablePaths: this.editablePaths,
      }

      this.trigger(AppEvent.updateJsonViewerSidebar, updatedData)
    },
    exportTable() {
      this.trigger(AppEvent.beginExport, { table: this.table })
    },
    exportFiltered() {
      this.trigger(AppEvent.beginExport, {table: this.table, filters: this.filters} )
    },
    modifyRowData(data) {
      if (_.isArray(data)) {
        return data.map((item) => this.modifyRowData(item))
      }
      const output = {};
      const keys = Object.keys(data);

      for(const key of keys) {
        // skip internal columns
        if(key.startsWith(this.internalColumnPrefix)) continue;
        if(key.endsWith('--bks')) continue

        output[key] = data[key];
      }

      return output;
    },
    applyColumnChanges(columns) {
      if (!this.tabulator) return;

      this.tabulator.blockRedraw();

      columns.forEach(({name, filter}) => {
        if(filter) this.tabulator.showColumn(name)
        else this.tabulator.hideColumn(name)
      })

      this.tabulator.restoreRedraw();

      this.tabulator.redraw(true)
    },
    hideColumnByField(field: string) {
      this.tabulator.blockRedraw();
      this.tabulator.hideColumn(field);
      this.tabulator.restoreRedraw();
      this.tabulator.redraw(true)
    },
    forceFilter() {
      this.discardChanges();
      this.triggerFilter(draftFilters);
      this.$modal.hide(`discard-changes-modal-${this.tab.id}`);
    },
    focusingTable() {
      const classes = [...document.activeElement.classList.values()]
      return classes.some(c => c.startsWith('tabulator'))
    },
    handleRowFilterBuilderInput(filters: TableFilter[]) {
      setFilters(this.tab, filters)
      this.ownTabFilters = this.tab.filters
      this.debouncedSaveTab(this.tab)
    },
    // FIXME rename to expandForeignKeys (with s at the end), and it should be able
    // to fetch multiple paths
    async expandForeignKey(expandablePath: ExpandablePath) {
      const { path, tableKey } = expandablePath
      try {
        const table = await this.connection.selectTop(
          tableKey.toTable,
          0,
          1,
          [],
          [{
            field: tableKey.toColumn,
            type: '=',
            value: _.get(this.selectedRowData, path),
          }],
          tableKey.toSchema,
          ['*']
        )

        if (table.result.length > 0) {
          _.set(this.selectedRowData, path, table.result[0])
          this.selectedRow.setForeignData(path, table.result[0])

          // Add new expandable paths for the new table
          const tableKeys = await this.connection.getTableKeys(tableKey.toTable, tableKey.toSchema)
          const expandablePaths = tableKeys.map((key: TableKey) => ({
            path: [...path, key.fromColumn],
            tableKey: key,
          }))
          this.expandablePaths.push(...expandablePaths)
          this.selectedRow.pushExpandablePaths(...expandablePaths)
        }
      } catch (e) {
        log.error(e)
      }

      // Remove the path from the list of expandable paths
      const filteredExpandablePaths = this.expandablePaths.filter((p) => p !== expandablePath)
      this.expandablePaths = filteredExpandablePaths
      this.selectedRow.setExpandablePaths((expandablePaths: ExpandablePath[]) => expandablePaths.filter((p) => p !== expandablePath))

      this.updateJsonViewerSidebar()
    },
    handleRangeChange(ranges: RangeComponent[]) {
      this.updateJsonViewer({ range: ranges[0] })
    },
    /** Visualize button: hand the selection, or the table and its filters, to a plugin */
    async openInPlugin(item: ContextItem, event: Event) {
      const filters: TableFilter[] = Array.isArray(this.filters) ? this.filters : []
      let where = _.isString(this.filters) ? this.filters : ''
      try {
        if (filters.length > 0) {
          const conditions = await Promise.all(filters.map((filter) => this.connection.getQueryForFilter(filter)))
          where = joinFilters(conditions, filters)
        }
      } catch (ex) {
        log.error("Unable to build the filter condition for a plugin", ex)
      }
      const payload: GridStatusbarPayload = { selection: selectedCells(this.tabulator), table: this.table, filters, where }
      item.handler({ ...payload, event })
    },
    handleSwitchedTab(tab) {
      if (tab === this.tab) {
        this.handleTabActive()
      } else {
        this.handleTabInactive()
      }
    },
    tabActiveBindings() {
      return [
        {
          event: AppEvent.jsonViewerSidebarExpandPath,
          handler: this.expandForeignKey,
        },
        {
          event: AppEvent.jsonViewerSidebarValueChange,
          handler: this.handleJsonValueChange,
        },
        {
          event: AppEvent.pasteAsNewRows,
          handler: this.handlePasteAsNewRows,
        },
      ]
    },
    handleTabActive() {
      this.updateJsonViewerSidebar()
      this.registerHandlers(this.tabActiveBindings())
    },
    handleTabInactive() {
      this.unregisterHandlers(this.tabActiveBindings())
    },
    handleJsonValueChange({key, value}) {
      // this is just a safeguard, we shouldn't hit it but if we do it can save us from catastrophe
      if (!this.editable) return;

      const column = this.table.columns.find((c) => c.columnName === key);
      if (column) {
        const isJsonColumn = String(column.dataType).toUpperCase() === 'JSON' || String(column.dataType).toUpperCase() === 'JSONB'

        if (isJsonColumn && _.isObject(value)) {
          value = JSON.stringify(value)
        }
      }
      this.selectedRow?.getCell(key).setValue(value)
    },
    debouncedSaveTab: _.debounce(function(tab) {
      this.$store.dispatch('tabs/save', tab)
    }, 300),
  }
});
</script>
