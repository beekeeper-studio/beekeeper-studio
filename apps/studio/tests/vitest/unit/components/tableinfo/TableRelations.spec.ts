import { describe, it, expect } from "vitest";
import { shallowMount, createLocalVue } from "@vue/test-utils";
import Vuex from "vuex";
import TableRelations from "@/components/tableinfo/TableRelations.vue";

const localVue = createLocalVue();
localVue.use(Vuex);
localVue.directive("hotkey", {});

describe("TableRelations", () => {
  it("configures the Name column with adequate minWidth, widthGrow, and resizable", () => {
    const store = new Vuex.Store({
      state: {
        tables: [],
        usedConfig: { readOnlyMode: false },
        connection: {},
      },
      getters: {
        dialect: () => "postgresql",
        schemas: () => [],
        schemaTables: () => [],
        dialectData: () => ({
          constraintActions: [],
          disabledFeatures: {},
        }),
      },
    });

    const wrapper = shallowMount(TableRelations, {
      localVue,
      store,
      propsData: {
        table: { name: "users", columns: [] },
        properties: { relations: [] },
        tabId: "test-tab",
        active: false,
        tabState: { dirty: false },
      },
      mocks: {
        $vHotkeyKeymap: () => ({}),
      },
    });

    const columns: any[] = (wrapper.vm as any).tableColumns;
    const nameCol = columns.find((c: any) => c && c.field === "constraintName");

    expect(nameCol).toBeDefined();
    expect(nameCol.title).toBe("Name");
    expect(nameCol.minWidth).toBe(200);
    expect(nameCol.widthGrow).toBe(2);
    expect(nameCol.resizable).toBe(true);
  });

  it("offers raw column and table names as list editor values", () => {
    const store = new Vuex.Store({
      state: {
        tables: [{ name: "x&y", schema: "public", columns: [] }],
        usedConfig: { readOnlyMode: false },
        connection: {},
      },
      getters: {
        dialect: () => "postgresql",
        schemas: () => ["a<b"],
        schemaTables: () => [],
        dialectData: () => ({
          constraintActions: [],
          disabledFeatures: {},
        }),
      },
    });

    const wrapper = shallowMount(TableRelations, {
      localVue,
      store,
      propsData: {
        table: { name: "users", columns: [{ columnName: "a&b" }] },
        properties: { relations: [] },
        tabId: "test-tab",
        active: false,
        tabState: { dirty: false },
      },
      mocks: {
        $vHotkeyKeymap: () => ({}),
      },
    });

    const vm = wrapper.vm as any;
    const valueOf = (item: any) => (typeof item === "string" ? item : item.value);
    const fromColumn = vm.tableColumns.find((c: any) => c && c.field === "fromColumn");
    const cell = { getRow: () => ({ getData: () => ({}) }) };

    const fromColumnOptions = fromColumn.editorParams.valuesLookup();
    const tables = vm.getTables(cell);

    expect(fromColumnOptions.map(valueOf)).toEqual(["a&b"]);
    expect(tables.map(valueOf)).toEqual(["x&y"]);
    // The editor input takes its text from the label, so the label must be the
    // raw name while only the dropdown item is HTML-escaped.
    expect(fromColumnOptions.map((option: any) => option.label)).toEqual(["a&b"]);
    expect(tables.map((option: any) => option.label)).toEqual(["x&y"]);
    expect(fromColumn.editorParams.itemFormatter("a&b")).toBe("a&amp;b");
    expect(vm.tableColumns.find((c: any) => c && c.field === "toSchema")
      .editorParams.itemFormatter("a<b")).toBe("a&lt;b");
  });
});
