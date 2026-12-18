import { describe, it, expect, vi } from "vitest";
import { shallowMount, createLocalVue } from "@vue/test-utils";
import Vuex from "vuex";
import TableRelations from "@/components/tableinfo/TableRelations.vue";

const localVue = createLocalVue();
localVue.use(Vuex);
localVue.directive("hotkey", {});

describe("TableRelations", () => {
  const createWrapper = (connectionOverrides: Record<string, any> = {}, notyError = vi.fn()) => {
    const store = new Vuex.Store({
      state: {
        tables: [],
        usedConfig: { readOnlyMode: false },
        connection: connectionOverrides,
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

    return shallowMount(TableRelations, {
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
        $noty: { error: notyError, success: vi.fn() },
      },
    });
  };

  it("configures the Name column with adequate minWidth, widthGrow, and resizable", () => {
    const wrapper = createWrapper();

    const columns: any[] = (wrapper.vm as any).tableColumns;
    const nameCol = columns.find((c: any) => c && c.field === "constraintName");

    expect(nameCol).toBeDefined();
    expect(nameCol.title).toBe("Name");
    expect(nameCol.minWidth).toBe(200);
    expect(nameCol.widthGrow).toBe(2);
    expect(nameCol.resizable).toBe(true);
  });

  it("shows a toast, pins ErrorAlert outside the scrollable container, and clears error on close or undo", async () => {
    const error = new Error("Relation creation failed");
    const notyError = vi.fn();
    const wrapper = createWrapper({
      alterRelation: vi.fn().mockRejectedValue(error),
    }, notyError);

    await (wrapper.vm as any).submitApply();

    expect((wrapper.vm as any).error).toBe(error);
    expect(notyError).toHaveBeenCalledWith("Relation creation failed");

    const pinnedAlert = wrapper.find(".table-info-error error-alert-stub");
    expect(pinnedAlert.exists()).toBe(true);
    expect(wrapper.find(".table-info-table-wrap error-alert-stub").exists()).toBe(false);

    pinnedAlert.vm.$emit("close");
    await wrapper.vm.$nextTick();
    expect((wrapper.vm as any).error).toBeNull();

    await (wrapper.vm as any).submitApply();
    expect((wrapper.vm as any).error).toBe(error);
    (wrapper.vm as any).submitUndo();
    expect((wrapper.vm as any).error).toBeNull();
  });

  it("shows a toast and sets error when submitSql fails", async () => {
    const error = new Error("Relation SQL failed");
    const notyError = vi.fn();
    const wrapper = createWrapper({
      alterRelationSql: vi.fn().mockRejectedValue(error),
    }, notyError);

    await (wrapper.vm as any).submitSql();

    expect((wrapper.vm as any).error).toBe(error);
    expect(notyError).toHaveBeenCalledWith("Relation SQL failed");
    expect(wrapper.find(".table-info-error error-alert-stub").exists()).toBe(true);
  });
});
