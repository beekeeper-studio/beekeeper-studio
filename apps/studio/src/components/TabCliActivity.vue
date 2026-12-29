<template>
  <div class="cli-activity-wrapper">
    <div class="tabletable tabcontent flex-col view-only cli-activity">
      <div class="cli-activity-header">
        <div class="select-wrap client-select">
          <select
            v-if="clients.length"
            class="form-control"
            :value="tab.context.clientId"
            @change="openClientActivity($event.target.value)"
          >
            <option
              v-if="!currentClientApproved"
              :value="tab.context.clientId"
            >
              {{ tab.context.clientName }}
            </option>
            <option
              v-for="client in clients"
              :key="client.id"
              :value="client.id"
            >
              {{ client.name }}
            </option>
          </select>
          <select v-else class="form-control" disabled>
            <option>No clients</option>
          </select>
        </div>
        <button
          type="button"
          class="btn btn-icon"
          v-tooltip="'Clear'"
          :disabled="!clearableCount"
          @click.prevent="clear"
        >
          <i class="material-icons">delete_sweep</i>
        </button>
      </div>
      <div v-show="!rows.length" class="empty-placeholder">
        <p>No activity recorded</p>
        <p class="empty-placeholder-sub">
          See the full log in
          <a href="#" @click.prevent="showFullLog">cli.log</a>
        </p>
      </div>
      <div class="table-view-wrapper">
        <div ref="table" class="spreadsheet-table" />
      </div>
      <EditorModal
        ref="editorModal"
        :binary-encoding="$bksConfig.ui.general.binaryEncoding"
      />
      <ColumnFilterModal
        :modal-name="columnFilterModalName"
        :columns-with-filter-and-order="columnsWithFilterAndOrder"
        :has-pending-changes="false"
        @changed="applyColumnChanges"
      />

      <statusbar :active="active">
        <div class="truncate statusbar-info">
          <span
            class="statusbar-item"
            v-tooltip="$pluralize('call', rows.length, true)"
          >
            <i class="material-icons">tag</i>
            <span>{{ rows.length.toLocaleString() }}</span>
          </span>
          <span v-if="runningCount" class="statusbar-item">
            {{ runningCount }} running
          </span>
        </div>

        <div class="col x4 statusbar-actions flex-right">
          <span
            v-if="hiddenColumnCount"
            class="btn hidden-column-count statusbar-item"
            v-tooltip="
              `${$pluralize('column', hiddenColumnCount, true)} hidden`
            "
          >
            <a tabindex="0" @click.prevent="showColumnFilterModal">
              <i class="material-icons">visibility_off</i>
            </a>
          </span>
          <x-button class="actions-btn btn btn-flat">
            <i class="material-icons">settings</i>
            <i class="material-icons">arrow_drop_down</i>
            <x-menu>
              <x-menuitem @click="showColumnFilterModal">
                <x-label>Hide columns ({{ hiddenColumnCount }})</x-label>
              </x-menuitem>
              <x-menuitem @click="showFullLog">
                <x-label>Show cli.log in folder</x-label>
              </x-menuitem>
            </x-menu>
          </x-button>
        </div>
      </statusbar>
    </div>
  </div>
</template>

<script lang="ts">
import Vue from "vue";
import { mapActions, mapMutations, mapState } from "vuex";
import _ from "lodash";
import type {
  CellComponent,
  ColumnComponent,
  RangeComponent,
  RowComponent,
  TabulatorFull,
} from "tabulator-tables";
import type { JSONRPCID } from "json-rpc-2.0";
import Statusbar from "@/components/common/StatusBar.vue";
import ColumnFilterModal from "@/components/tableview/ColumnFilterModal.vue";
import EditorModal from "@/components/tableview/EditorModal.vue";
import { AppEvent } from "@/common/AppEvent";
import { tabulatorForTableData } from "@/common/tabulator";
import { escapeHtml } from "@shared/lib/tabulator";
import {
  commonColumnMenu,
  copyActionsMenu,
  createMenuItem,
} from "@/lib/menu/tableMenu";
import type { CliActivity } from "@/store/modules/CliModule";
import type { ApprovedClientSnapshot } from "@/services/cliServer/types";

interface Row {
  requestId: JSONRPCID;
  time: string;
  method: string;
  status: string;
  duration: number | null;
  params: string;
  error: string | null;
}

function toRow(activity: CliActivity): Row {
  const entry = activity.ended ?? activity.started;
  let status = "Running";
  if (activity.ended) {
    status = activity.ended.ok ? "OK" : (activity.ended.error?.code ?? "Error");
  }
  return {
    requestId: activity.requestId,
    time: new Date(entry.time).toLocaleTimeString(),
    method: entry.method,
    status,
    duration: activity.ended?.durationMs ?? null,
    params: JSON.stringify(entry.params ?? {}),
    error: activity.ended?.error?.message ?? null,
  };
}

function statusFormatter(cell: CellComponent) {
  const status = cell.getValue();
  let badge = "badge-danger";
  if (status === "Running") {
    badge = "badge-info";
  } else if (status === "OK") {
    badge = "badge-success";
  }
  return `<span class="badge badge-primary ${badge}">${escapeHtml(status)}</span>`;
}

export default Vue.extend({
  components: { Statusbar, ColumnFilterModal, EditorModal },
  props: {
    tab: {
      type: Object,
      required: true,
    },
    active: {
      type: Boolean,
      default: false,
    },
  },
  data() {
    return {
      tabulator: null as TabulatorFull | null,
      // Tabulator's column state isn't reactive, so this is bumped whenever it changes.
      hiddenColumns: [] as string[],
    };
  },
  computed: {
    ...mapState("cli", {
      allActivities: "activities",
      focusedActivity: "focusedActivity",
      clients: "clients",
    }),
    currentClientApproved(): boolean {
      return this.clients.some(
        (client: ApprovedClientSnapshot) =>
          client.id === this.tab.context.clientId,
      );
    },
    activities(): CliActivity[] {
      return this.allActivities.filter(
        (activity: CliActivity) =>
          (activity.ended ?? activity.started).clientId ===
          this.tab.context.clientId,
      );
    },
    rows(): Row[] {
      return this.activities.map(toRow).reverse();
    },
    clearableCount(): number {
      return this.activities.filter((activity) => activity.ended).length;
    },
    runningCount(): number {
      return this.activities.filter((activity) => !activity.ended).length;
    },
    columns() {
      const cellMenu = (_e: MouseEvent, cell: CellComponent) => {
        const ranges = cell.getTable().getRanges();
        const items = [
          this.viewAsJsonMenuItem(ranges),
          { separator: true },
          {
            label: createMenuItem("View in modal"),
            action: () => this.openCellEditorModal(cell),
          },
        ];
        if (cell.getRow().getData().method === "executeQuery") {
          items.push(this.openInQueryTabMenuItem(cell.getRow()));
        }
        return [
          ...items,
          { separator: true },
          ...copyActionsMenu({ tabulator: cell.getTable() }),
        ];
      };
      const headerMenu = (_e: MouseEvent, column: ColumnComponent) => {
        let hideColumnLabel = `Hide ${column.getDefinition().title}`;
        if (hideColumnLabel.length > 33) {
          hideColumnLabel = hideColumnLabel.slice(0, 30) + "...";
        }
        return [
          ...copyActionsMenu({ tabulator: column.getTable() }),
          { separator: true },
          ...commonColumnMenu,
          { separator: true },
          {
            label: createMenuItem(hideColumnLabel),
            action: () => this.hideColumnByField(column.getField()),
          },
          {
            label: createMenuItem("Reset layout"),
            action: () => column.getTable().setColumnLayout(this.columns),
          },
          this.openColumnFilterMenuItem,
        ];
      };
      const defaults = {
        tooltip: true,
        resizable: "header",
        contextMenu: cellMenu,
        headerContextMenu: headerMenu,
      };
      return [
        { ...defaults, field: "time", title: "Time", width: 110 },
        { ...defaults, field: "method", title: "Method", width: 180 },
        {
          ...defaults,
          field: "status",
          title: "Status",
          width: 140,
          formatter: statusFormatter,
        },
        {
          ...defaults,
          field: "duration",
          title: "Duration",
          width: 100,
          hozAlign: "right",
          formatter: (cell: CellComponent) => {
            const value = cell.getValue();
            return value === null ? "" : `${value} ms`;
          },
        },
        {
          ...defaults,
          field: "params",
          title: "Params",
          width: 400,
        },
        {
          ...defaults,
          field: "error",
          title: "Error",
          width: 400,
        },
      ];
    },
    columnsWithFilterAndOrder() {
      return this.columns.map((c, idx) => ({
        name: c.field,
        dataType: "",
        filter: !this.hiddenColumns.includes(c.field),
        order: idx,
      }));
    },
    hiddenColumnCount(): number {
      return this.hiddenColumns.length;
    },
    columnFilterModalName(): string {
      return `column-filter-modal-cli-activity-${this.tab.id}`;
    },
    openColumnFilterMenuItem() {
      return {
        label: createMenuItem("Open Column Filter"),
        action: this.showColumnFilterModal,
      };
    },
  },
  watch: {
    focusedActivity() {
      this.selectFocusedActivity();
    },
    rows(rows: Row[], oldRows: Row[]) {
      if (!this.tabulator) {
        return;
      }
      const ids = new Set(rows.map((r) => r.requestId));
      const oldIds = new Set(oldRows.map((r) => r.requestId));
      const added = rows.filter((r) => !oldIds.has(r.requestId));
      const updated = rows.filter((r) => oldIds.has(r.requestId));
      const removed = oldRows.filter((r) => !ids.has(r.requestId));
      // Updating in place keeps the selection and scroll position while calls stream in.
      if (removed.length) {
        this.tabulator.deleteRow(removed.map((r) => r.requestId));
      }
      if (updated.length) {
        this.tabulator.updateData(updated);
      }
      if (added.length) {
        this.tabulator.addData(added, true);
      }
    },
    active() {
      if (!this.tabulator) {
        if (this.active) {
          this.initialize();
        }
        return;
      }
      if (this.active) {
        this.tabulator.restoreRedraw();
        this.$nextTick(() => {
          this.tabulator.redraw();
        });
      } else {
        this.tabulator.blockRedraw();
      }
    },
  },
  mounted() {
    if (this.active) {
      this.initialize();
    }
  },
  beforeDestroy() {
    this.tabulator?.destroy();
  },
  methods: {
    ...mapMutations("cli", ["focusActivity", "clearActivities"]),
    ...mapActions("tabs", { saveTab: "save" }),
    initialize() {
      this.tabulator = tabulatorForTableData(this.$refs.table as HTMLElement, {
        persistenceID: `cli-activity-${this.tab.context.clientId}`,
        index: "requestId",
        data: this.rows,
        columns: this.columns,
        rowHeader: false,
        // Without a row header, range rows would turn the first column into one.
        selectableRangeRows: false,
        selectableRangeFill: false,
        onRangeChange: (ranges: RangeComponent[]) => {
          this.updateJsonViewer(_.last(ranges)?.getRows()?.[0]);
        },
      });
      this.tabulator.on("columnVisibilityChanged", this.syncHiddenColumns);
      this.tabulator.on("tableBuilt", () => {
        this.syncHiddenColumns();
        this.selectFocusedActivity();
      });
    },
    syncHiddenColumns() {
      this.hiddenColumns = this.tabulator
        .getColumns()
        .filter((c) => !c.isVisible())
        .map((c) => c.getField());
    },
    selectFocusedActivity() {
      const focus = this.focusedActivity;
      if (!this.tabulator || focus?.clientId !== this.tab.context.clientId) {
        return;
      }
      this.focusActivity(null);
      const row = this.tabulator.getRow(focus.requestId);
      if (!row) {
        return;
      }
      const cells = row.getCells();
      this.tabulator.modules.selectRange
        .resetRanges()
        .setBounds(cells[0]._cell, cells[cells.length - 1]._cell);
      this.tabulator.scrollToRow(row, "center", false);
      this.updateJsonViewer(row);
    },
    openClientActivity(clientId: string) {
      const client = this.clients.find(
        (client: ApprovedClientSnapshot) => client.id === clientId,
      );
      this.tab.context = { clientId: client.id, clientName: client.name };
      this.saveTab(this.tab);
    },
    async showFullLog() {
      const logFilePath = await this.$util.send("cliServer/logFilePath");
      this.$native.files.showItemInFolder(logFilePath);
    },
    clear() {
      this.clearActivities(this.tab.context.clientId);
    },
    viewAsJsonMenuItem(ranges: RangeComponent[]) {
      return {
        label: createMenuItem(
          "View as JSON",
          this.$bksConfig.getKeybindings(
            "context-menu",
            "general.jsonViewerSidebar",
          ),
          { icon: "data_object" },
        ),
        action: () => {
          this.trigger(AppEvent.selectSecondarySidebarTab, "json-viewer");
          this.trigger(AppEvent.toggleSecondarySidebar, true);
          this.updateJsonViewer(_.last(ranges)?.getRows()?.[0]);
        },
      };
    },
    updateJsonViewer(row?: RowComponent) {
      const requestId = row?.getData().requestId;
      const activity = this.activities.find((a) => a.requestId === requestId);
      this.trigger(AppEvent.updateJsonViewerSidebar, {
        dataId: requestId ?? -1,
        value: activity ? { ...activity.started, ...activity.ended } : {},
        expandablePaths: [],
        signs: {},
        editablePaths: [],
      });
    },
    openInQueryTabMenuItem(row: RowComponent) {
      const requestId = row.getData().requestId;
      const activity = this.activities.find((a) => a.requestId === requestId);
      const params = (activity.ended ?? activity.started).params;
      let label = "Open in new query tab";
      if (params?.sqlTruncated) {
        label = "Open in new query tab (SQL was cut short in the log)";
      }
      return {
        label: createMenuItem(label),
        action: () => this.trigger(AppEvent.newTab, params?.sql),
        disabled: params?.sqlTruncated === true,
      };
    },
    openCellEditorModal(cell: CellComponent) {
      this.$refs.editorModal.openModal(cell.getValue(), undefined, {
        cell,
        isReadOnly: true,
      });
    },
    showColumnFilterModal() {
      this.$modal.show(this.columnFilterModalName);
    },
    applyColumnChanges(columns: { name: string; filter: boolean }[]) {
      if (!this.tabulator) {
        return;
      }
      this.tabulator.blockRedraw();
      columns.forEach(({ name, filter }) => {
        if (filter) {
          this.tabulator.showColumn(name);
        } else {
          this.tabulator.hideColumn(name);
        }
      });
      this.tabulator.restoreRedraw();
      this.tabulator.redraw(true);
    },
    hideColumnByField(field: string) {
      this.tabulator.blockRedraw();
      this.tabulator.hideColumn(field);
      this.tabulator.restoreRedraw();
      this.tabulator.redraw(true);
    },
  },
});
</script>

<style lang="scss" scoped>
.empty-placeholder {
  z-index: 1;
  text-align: center;
  margin-top: 1.5rem;

  p {
    margin: 0;
  }

  p + p {
    margin-top: 0.5rem;
  }
}

.empty-placeholder-sub {
  font-size: 1rem;
  font-weight: normal;
  color: var(--text-light);

  a {
    text-decoration: underline;
  }
}

.cli-activity-header {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.5rem 1rem;
  background: var(--table-filter-bg);
}

.client-select {
  width: auto;
  box-shadow: none;
  background: var(--btn-flat-bg);
  cursor: pointer;

  &:hover {
    background: var(--btn-flat-bg-hover);
  }

  > select {
    --input-bg: transparent;
    min-width: 120px;
  }
}


.cli-activity-wrapper {
  display: flex;
  position: absolute;
  top: 0;
  left: 0;
  bottom: 0;
  right: 0;
}

.cli-activity ::v-deep .badge {
  margin: 0;
}
</style>
