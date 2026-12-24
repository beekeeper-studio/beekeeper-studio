import { describe, it, expect, vi } from "vitest";
import { shallowMount, createLocalVue } from "@vue/test-utils";
import Vuex from "vuex";
import TableSchemaValidation from "@/components/tableinfo/TableSchemaValidation.vue";

const localVue = createLocalVue();
localVue.use(Vuex);
localVue.directive("hotkey", {});
localVue.directive("tooltip", {});

describe("TableSchemaValidation", () => {
  it("shows a toast notification and pins ErrorAlert outside the scrollable container when submitApply fails", async () => {
    const error = new Error("Invalid validator syntax");
    const notyError = vi.fn();

    const store = new Vuex.Store({
      state: {
        connection: {
          setCollectionValidation: vi.fn().mockRejectedValue(error),
        },
      },
    });

    const wrapper = shallowMount(TableSchemaValidation, {
      localVue,
      store,
      propsData: {
        table: { name: "users" },
        active: false,
        tabState: { dirty: false },
      },
      mocks: {
        $vHotkeyKeymap: () => ({}),
        $bksConfigUI: { getKeybindingLabel: () => "" },
        $noty: { error: notyError, success: vi.fn() },
      },
    });

    await (wrapper.vm as any).submitApply();

    expect((wrapper.vm as any).error).toBe(error);
    expect(notyError).toHaveBeenCalledWith("Invalid validator syntax");

    const pinnedAlert = wrapper.find(".table-info-error error-alert-stub");
    expect(pinnedAlert.exists()).toBe(true);
    expect(pinnedAlert.attributes("closable")).toBe("true");
    expect(wrapper.find(".table-info-table-wrap error-alert-stub").exists()).toBe(false);

    pinnedAlert.vm.$emit("close");
    await wrapper.vm.$nextTick();

    expect((wrapper.vm as any).error).toBeNull();
    expect(wrapper.find(".table-info-error").exists()).toBe(false);
  });
});
