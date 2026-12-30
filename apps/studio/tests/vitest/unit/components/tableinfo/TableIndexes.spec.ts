import { describe, it, expect } from "vitest";
import { shallowMount, createLocalVue } from "@vue/test-utils";
import Vuex from "vuex";
import TableIndexes from "@/components/tableinfo/TableIndexes.vue";

const localVue = createLocalVue();
localVue.use(Vuex);
localVue.directive("hotkey", {});

describe("TableIndexes", () => {
  it("configures the Name column with adequate minWidth, widthGrow, and resizable", () => {
    const store = new Vuex.Store({
      state: {
        connectionType: "postgresql",
        usedConfig: { readOnlyMode: false },
        connection: {
          supportedFeatures: () => ({ indexNullsNotDistinct: false }),
        },
      },
      getters: {
        dialect: () => "postgresql",
        dialectData: () => ({
          disabledFeatures: {},
        }),
      },
    });

    const wrapper = shallowMount(TableIndexes, {
      localVue,
      store,
      propsData: {
        table: { name: "users", columns: [] },
        properties: { indexes: [] },
        tabId: "test-tab",
        active: false,
        tabState: { dirty: false },
      },
      mocks: {
        $vHotkeyKeymap: () => ({}),
      },
    });

    const columns: any[] = (wrapper.vm as any).tableColumns;
    const nameCol = columns.find((c: any) => c && c.field === "name");

    expect(nameCol).toBeDefined();
    expect(nameCol.title).toBe("Name");
    expect(nameCol.minWidth).toBe(200);
    expect(nameCol.widthGrow).toBe(2);
    expect(nameCol.resizable).toBe(true);
  });

  function getIndexColumns(connectionType: string, columns: string[]) {
    const store = new Vuex.Store({
      state: {
        connectionType,
        usedConfig: { readOnlyMode: false },
        connection: {
          supportedFeatures: () => ({ indexNullsNotDistinct: false }),
        },
      },
      getters: {
        dialect: () => connectionType,
        dialectData: () => ({
          disabledFeatures: {},
        }),
      },
    });

    const wrapper = shallowMount(TableIndexes, {
      localVue,
      store,
      propsData: {
        table: { name: "users", columns: [] },
        properties: { indexes: [] },
        tabId: "test-tab",
        active: false,
        tabState: { dirty: false },
      },
      mocks: {
        $vHotkeyKeymap: () => ({}),
      },
    });

    const vm = wrapper.vm as any;
    vm.newRows = [{
      getData: () => ({
        name: "users_index_1",
        unique: false,
        columns: JSON.stringify(columns),
      }),
    }];

    const result = vm.getPayload().additions[0].columns;
    wrapper.destroy();
    return result;
  }

  it("keeps ASC order for column names that end in an order keyword", () => {
    expect(getIndexColumns("postgresql", ["ITEM_DESC", "context", "title DESC"])).toEqual([
      { name: "ITEM_DESC", order: "ASC" },
      { name: "context", order: "ASC" },
      { name: "title", order: "DESC" },
    ]);
  });

  it("does not interpret a SQL column name ending in TEXT as a MongoDB index", () => {
    expect(getIndexColumns("postgresql", ["body TEXT"])).toEqual([
      { name: "body TEXT", order: "ASC" },
    ]);
  });

  it("keeps TEXT in a descending SQL column name", () => {
    expect(getIndexColumns("postgresql", ["body TEXT DESC"])).toEqual([
      { name: "body TEXT", order: "DESC" },
    ]);
  });

  it("parses MongoDB index types only as separate keywords", () => {
    expect(getIndexColumns("mongodb", ["context", "body TEXT", "location 2DSPHERE", "title DESC"])).toEqual([
      { name: "context", order: "ASC" },
      { name: "body", order: "text" },
      { name: "location", order: "2dsphere" },
      { name: "title", order: "DESC" },
    ]);
  });

  it("preserves MySQL index prefix lengths", () => {
    expect(getIndexColumns("mysql", ["title(10) DESC"])).toEqual([
      { name: "title", order: "DESC", prefix: 10 },
    ]);
  });
});
