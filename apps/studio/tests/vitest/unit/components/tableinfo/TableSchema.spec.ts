import { describe, it, expect, vi } from "vitest";
import { shallowMount, createLocalVue } from "@vue/test-utils";
import Vuex from "vuex";
import TableSchema from "@/components/tableinfo/TableSchema.vue";

const localVue = createLocalVue();
localVue.use(Vuex);
localVue.directive("hotkey", {});

describe("TableSchema", () => {
  it("configures the Name column with adequate minWidth, widthGrow, and resizable", () => {
    const store = new Vuex.Store({
      getters: {
        dialect: () => "postgresql",
        dialectData: () => ({
          columnTypes: [{ pretty: "varchar(255)" }],
          disabledFeatures: {},
        }),
      },
      state: {
        database: {},
        connection: {},
        usedConfig: { readOnlyMode: false },
      },
    });

    const wrapper = shallowMount(TableSchema, {
      localVue,
      store,
      propsData: {
        table: {
          name: "users",
          entityType: "table",
          columns: [{ columnName: "id", dataType: "integer" }],
        },
        tabID: "test-tab",
        active: false,
        primaryKeys: [],
        tabState: { dirty: false },
      },
      mocks: {
        $vHotkeyKeymap: () => ({}),
      },
    });

    const columns: any[] = (wrapper.vm as any).tableColumns;
    const nameCol = columns.find((c) => c.field === "columnName");

    expect(nameCol).toBeDefined();
    expect(nameCol.title).toBe("Name");
    expect(nameCol.minWidth).toBe(200);
    expect(nameCol.widthGrow).toBe(2);
    expect(nameCol.resizable).toBe(true);
  });

  it("shows a toast and pins ErrorAlert outside the scrollable container when submitApply fails", async () => {
    const error = new Error("ALTER TABLE failed");
    const notyError = vi.fn();

    const store = new Vuex.Store({
      getters: {
        dialect: () => "postgresql",
        dialectData: () => ({
          columnTypes: [{ pretty: "varchar(255)" }],
          disabledFeatures: {},
        }),
      },
      state: {
        database: "app_db",
        connection: {
          alterTable: vi.fn().mockRejectedValue(error),
        },
        usedConfig: { readOnlyMode: false },
      },
    });

    const wrapper = shallowMount(TableSchema, {
      localVue,
      store,
      propsData: {
        table: {
          name: "users",
          entityType: "table",
          columns: [{ columnName: "id", dataType: "integer" }],
        },
        tabID: "test-tab",
        active: false,
        primaryKeys: [],
        tabState: { dirty: false },
      },
      mocks: {
        $vHotkeyKeymap: () => ({}),
        $noty: { error: notyError, success: vi.fn(), info: vi.fn() },
      },
    });

    await (wrapper.vm as any).submitApply();

    expect((wrapper.vm as any).error).toBe(error);
    expect(notyError).toHaveBeenCalledWith("ALTER TABLE failed");

    const pinnedAlert = wrapper.find(".table-info-error error-alert-stub");
    expect(pinnedAlert.exists()).toBe(true);
    expect(pinnedAlert.attributes("closable")).toBe("true");
    expect(wrapper.find(".table-info-table-wrap error-alert-stub").exists()).toBe(false);

    pinnedAlert.vm.$emit("close");
    await wrapper.vm.$nextTick();

    expect((wrapper.vm as any).error).toBeNull();
    expect(wrapper.find(".table-info-error").exists()).toBe(false);
  });

  it("shows a toast and sets error when submitSql fails", async () => {
    const error = new Error("SQL generation failed");
    const notyError = vi.fn();

    const store = new Vuex.Store({
      getters: {
        dialect: () => "postgresql",
        dialectData: () => ({
          columnTypes: [{ pretty: "varchar(255)" }],
          disabledFeatures: {},
        }),
      },
      state: {
        database: "app_db",
        connection: {
          alterTableSql: vi.fn().mockRejectedValue(error),
        },
        usedConfig: { readOnlyMode: false },
      },
    });

    const wrapper = shallowMount(TableSchema, {
      localVue,
      store,
      propsData: {
        table: {
          name: "users",
          entityType: "table",
          columns: [{ columnName: "id", dataType: "integer" }],
        },
        tabID: "test-tab",
        active: false,
        primaryKeys: [],
        tabState: { dirty: false },
      },
      mocks: {
        $vHotkeyKeymap: () => ({}),
        $noty: { error: notyError, success: vi.fn(), info: vi.fn() },
      },
    });

    await (wrapper.vm as any).submitSql();

    expect((wrapper.vm as any).error).toBe(error);
    expect(notyError).toHaveBeenCalledWith("SQL generation failed");
    expect(wrapper.find(".table-info-error error-alert-stub").exists()).toBe(true);
  });
});
