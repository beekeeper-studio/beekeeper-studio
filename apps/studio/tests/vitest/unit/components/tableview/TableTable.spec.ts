import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import Vue from "vue";
import TimeAgo from "javascript-time-ago";
import en from "javascript-time-ago/locale/en";
import { shallowMount } from "@vue/test-utils";
import TableTable from "@/components/tableview/TableTable.vue";
import store from "@/store";
import { AppEventMixin } from "@/common/AppEvent";
import { ConfigMetadataProvider } from "@/common/bksConfig/ConfigMetadataProvider";
import platformInfo from "@/common/platform_info";
import { AppDbHandlers } from "@/handlers/appDbHandlers";
import { TestOrmConnection } from "@tests/lib/TestOrmConnection";
import { createConfig } from "@tests/vitest/integration/utils/config";

const handlers = AppDbHandlers as Record<string, any>;

TimeAgo.addDefaultLocale(en);

Vue.mixin(AppEventMixin);

function mountTableTable(tableName: string) {
  store.commit("newConnection", {
    id: 1,
    connectionType: "postgresql",
    defaultDatabase: "banana",
  });

  const $bksConfig = createConfig();
  const $bksConfigUI = new ConfigMetadataProvider({
    bksConfig: $bksConfig,
    platformInfo,
  });
  const wrapper = shallowMount(TableTable, {
    store,
    propsData: {
      active: false,
      tab: { id: 1 },
      table: { name: tableName, schema: "public", columns: [] },
    },
    mocks: {
      $util: {
        send(name: string, args: unknown) {
          return handlers[name](args);
        },
      },
      $bksConfig,
      $bksConfigUI,
      $pluralize: (word: string) => word,
    },
  });

  return wrapper.vm as any;
}

// Regression coverage for #4222.
// `buildPendingInserts` used to JSON.stringify every postgres jsonb cell, even
// when the user typed a string (which Tabulator hands back unparsed). That
// double-encoded the value before it ever left the renderer.
describe("TableTable.vue — buildPendingInserts", () => {
  const buildPendingInserts = (TableTable as any).options.methods.buildPendingInserts;

  function makeContext({
    columns,
    rowData,
    dialect = "postgresql",
  }: {
    columns: { columnName: string; dataType: string; generated?: boolean }[];
    rowData: Record<string, unknown>;
    dialect?: string;
  }) {
    return {
      table: {
        name: "jsontest",
        schema: "public",
        columns,
      },
      dialect,
      dialectData: { requireDataset: false },
      database: "banana",
      pendingChanges: {
        inserts: [{ row: { getData: () => rowData } }],
        updates: [],
        deletes: [],
      },
      isPrimaryKey(col: string) {
        return col === "id";
      },
    };
  }

  it("does not JSON.stringify a jsonb cell that is already a string (issue-4222)", () => {
    const ctx = makeContext({
      columns: [
        { columnName: "id", dataType: "integer" },
        { columnName: "data", dataType: "jsonb" },
      ],
      rowData: { id: 1, data: '{"hello":"world"}' },
    });

    const [insert] = buildPendingInserts.call(ctx);

    expect(insert.data[0].data).toBe('{"hello":"world"}');
  });

  it("JSON.stringifies a jsonb cell when the value is an object", () => {
    const ctx = makeContext({
      columns: [
        { columnName: "id", dataType: "integer" },
        { columnName: "data", dataType: "jsonb" },
      ],
      rowData: { id: 2, data: { hello: "world" } },
    });

    const [insert] = buildPendingInserts.call(ctx);

    expect(insert.data[0].data).toBe('{"hello":"world"}');
  });

  it("leaves a JSON scalar string for a jsonb cell untouched (issue-4222)", () => {
    const ctx = makeContext({
      columns: [
        { columnName: "id", dataType: "integer" },
        { columnName: "data", dataType: "jsonb" },
      ],
      rowData: { id: 3, data: '"plain"' },
    });

    const [insert] = buildPendingInserts.call(ctx);

    expect(insert.data[0].data).toBe('"plain"');
  });

  it("does not touch jsonb cells on non-postgres dialects", () => {
    const ctx = makeContext({
      columns: [
        { columnName: "id", dataType: "integer" },
        { columnName: "data", dataType: "jsonb" },
      ],
      rowData: { id: 4, data: { hello: "world" } },
      dialect: "mysql",
    });

    const [insert] = buildPendingInserts.call(ctx);

    expect(insert.data[0].data).toEqual({ hello: "world" });
  });
});

// The JSON sidebar debounces edits, so another row can be selected by the time
// one arrives here. It must never be written to that other row.
describe("TableTable.vue — handleJsonValueChange", () => {
  const { handleJsonValueChange, idForRow } = (TableTable as any).options.methods;

  /** `ids` are the primary keys of the loaded rows, in order. */
  function setup(ids: unknown[], selectedIndex: number, { dataType = "jsonb", cellValue = {} as unknown } = {}) {
    const rows = ids.map((id, index) => {
      const setValue = vi.fn();
      return { data: { id }, position: index + 1, setValue, getCell: () => ({ setValue, getValue: () => cellValue }) };
    });
    const ctx = {
      editable: true,
      primaryKeys: ["id"],
      table: { columns: [{ columnName: "doc", dataType }] },
      idForRow,
      positionRowOf: (row: any) => row.position,
      tabulator: { searchRows: (matches: any) => rows.filter((row) => matches(row.data)) },
      selectedRow: rows[selectedIndex],
      selectedRowId: "",
      selectedRowPosition: selectedIndex + 1,
    };
    ctx.selectedRowId = idForRow.call(ctx, rows[selectedIndex].data);

    return {
      change: (rowId: string, rowPos: number, value: unknown = { a: 1 }) =>
        handleJsonValueChange.call(ctx, { key: "doc", value, rowId, rowPos }),
      /** Indexes of the rows that have been written to */
      written: () => rows.flatMap((row, index) => row.setValue.mock.calls.map(() => index)),
      rows,
    };
  }

  it("writes to the selected row", () => {
    const { change, written, rows } = setup([1, 2], 0);
    change("1", 1);
    expect(written()).toEqual([0]);
    expect(rows[0].setValue).toHaveBeenCalledWith('{"a":1}');
  });

  it("writes to the edited row when another row is selected", () => {
    const { change, written } = setup([1, 2], 1);
    change("1", 1);
    expect(written()).toEqual([0]);
  });

  it("tells new rows without a primary key apart", () => {
    const { change, written } = setup([1, null, null], 2);
    change("", 2);
    expect(written()).toEqual([1]);
  });

  it.each([
    ["is no longer loaded", "9", 1],
    ["has moved", "1", 5],
  ])("discards the edit when the edited row %s", (_name, rowId, rowPos) => {
    const { change, written } = setup([1, 2], 1);
    change(rowId, rowPos);
    expect(written()).toEqual([]);
  });

  it.each([
    ["a string", "hello world", '"hello world"'],
    ["a string that looks like a number", "123", '"123"'],
    ["a number", 5, "5"],
    ["a boolean", false, "false"],
    ["null", null, null],
  ])("writes %s in a jsonb column as valid JSON or NULL", (_name, value, expected) => {
    const { change, rows } = setup([1], 0, { cellValue: "hello" });
    change("1", 1, value);
    expect(rows[0].setValue).toHaveBeenCalledWith(expected);
  });

  it.each([
    ["an object", '{"a":1}', { a: 2 }, '{"a":2}'],
    ["an array", "[1,2]", [1, 3], "[1,3]"],
  ])("writes %s in a text column as a string", (_name, cellValue, value, expected) => {
    const { change, rows } = setup([1], 0, { dataType: "text", cellValue });
    change("1", 1, value);
    expect(rows[0].setValue).toHaveBeenCalledWith(expected);
  });

  it.each([
    ["array", "_text", ["x"], ["y"]],
    ["document", "object", { a: 1 }, { a: 2 }],
  ])("leaves a native %s as it is", (_name, dataType, cellValue, value) => {
    const { change, rows } = setup([1], 0, { dataType, cellValue });
    change("1", 1, value);
    expect(rows[0].setValue).toHaveBeenCalledWith(value);
  });

  it("leaves plain text in a text column as it is", () => {
    const { change, rows } = setup([1], 0, { dataType: "text", cellValue: "hello" });
    change("1", 1, "world");
    expect(rows[0].setValue).toHaveBeenCalledWith("world");
  });
});

// Regression coverage for #4567.
// `refreshTable()` used to re-fetch table KEYS but not column metadata, so a
// column rename was invisible after Refresh until the connection was reopened.
describe("TableTable.vue — refreshTable re-fetches columns (#4567)", () => {
  const refreshTable = (TableTable as any).options.methods.refreshTable;

  function makeRefreshCtx({ table }: { table: any }) {
    return {
      // the component instance state refreshTable touches:
      table,
      tabulator: {
        getPage: () => 1,
        replaceData: vi.fn().mockResolvedValue(undefined),
        getColumnLayout: () => [],
        setColumns: vi.fn().mockResolvedValue(undefined),
        setColumnLayout: vi.fn(),
        setPage: vi.fn(),
      },
      tableColumns: [],
      active: true,
      forceRedraw: false,
      // sibling method refreshTable calls:
      getTableKeys: vi.fn().mockResolvedValue(undefined),
      // the store dispatch we are asserting on:
      $store: { dispatch: vi.fn().mockResolvedValue(undefined) },
    };
  }

  it("dispatches updateTableColumns on explicit refresh (issue-4567)", async () => {
    const table = { name: "t", schema: "public", columns: [{ columnName: "c" }] };
    const ctx = makeRefreshCtx({ table });

    await refreshTable.call(ctx);

    expect(ctx.$store.dispatch).toHaveBeenCalledWith("updateTableColumns", table);
  });
});

describe("TableTable.vue — loadPersistence filters by tableId", () => {
  beforeEach(async () => {
    await TestOrmConnection.connect();
  });

  afterEach(async () => {
    await TestOrmConnection.disconnect();
  });

  it("reads back the layout persisted for this table", async () => {
    // public.one has to land first: the bug returned whichever row was
    // inserted first, whatever table was asked for.
    const one = mountTableTable("one");
    await one.persistenceWriter(one.tableId, "columns", ["one"]);

    const two = mountTableTable("two");
    await two.persistenceWriter(two.tableId, "columns", ["two"]);

    const vm = mountTableTable("two");
    await vm.loadPersistence();

    expect(vm.persistenceReader(vm.tableId, "columns")).toEqual(["two"]);
  });

  it("reads back nothing when this table has no persisted layout", async () => {
    const one = mountTableTable("one");
    await one.persistenceWriter(one.tableId, "columns", ["one"]);

    const vm = mountTableTable("other");
    await vm.loadPersistence();

    expect(vm.persistenceReader(vm.tableId, "columns")).toBe(false);
  });
});
