import { describe, it, expect, vi } from "vitest";
import { createLocalVue, shallowMount } from "@vue/test-utils";
import Vuex from "vuex";
import TableSchemaValidation from "@/components/tableinfo/TableSchemaValidation.vue";

const localVue = createLocalVue();
localVue.use(Vuex);
localVue.directive("tooltip", {});
localVue.directive("hotkey", {});

function deferred() {
  let resolve: (value?: any) => void;
  let reject: (reason?: any) => void;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const flush = () => new Promise((resolve) => setTimeout(resolve));

const validation = (level: string) => ({
  validationLevel: level,
  validationAction: "error",
  validator: { $jsonSchema: { bsonType: "object" } },
});

function mountValidation(connection: Record<string, any>) {
  return shallowMount(TableSchemaValidation, {
    localVue,
    store: new Vuex.Store({ state: { connection } }),
    propsData: { table: { name: "users" }, active: true, tabState: { dirty: false } },
    mocks: {
      $bksConfigUI: { getKeybindingLabel: () => "" },
      $vHotkeyKeymap: () => ({}),
      $noty: { success: vi.fn(), error: vi.fn() },
    },
    stubs: ["x-button", "x-buttons"],
  });
}

describe("TableSchemaValidation", () => {
  it("loads again when refreshed during a load", async () => {
    const first = deferred();
    const second = deferred();
    const getCollectionValidation = vi.fn()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const wrapper = mountValidation({ getCollectionValidation });

    wrapper.find(".actions a").trigger("click");
    wrapper.find(".actions a").trigger("click");
    expect(getCollectionValidation).toHaveBeenCalledTimes(1);

    first.resolve(validation("moderate"));
    await flush();
    expect(getCollectionValidation).toHaveBeenCalledTimes(2);

    second.resolve(validation("strict"));
    await flush();
    expect(wrapper.vm.$data.validationLevel).toEqual("strict");
    expect(wrapper.vm.$data.loading).toBe(false);
    expect(getCollectionValidation).toHaveBeenCalledTimes(2);
  });

  it("loads again when refreshed during a load that fails", async () => {
    const first = deferred();
    const getCollectionValidation = vi.fn()
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce(validation("strict"));
    const wrapper = mountValidation({ getCollectionValidation });

    wrapper.find(".actions a").trigger("click");
    first.reject(new Error("connection lost"));
    await flush();

    expect(getCollectionValidation).toHaveBeenCalledTimes(2);
    expect(wrapper.vm.$data.validationLevel).toEqual("strict");
    expect(wrapper.vm.$data.error).toBeNull();
  });

  it("loads again when refreshed while the changes are applied", async () => {
    const save = deferred();
    const getCollectionValidation = vi.fn()
      .mockResolvedValueOnce(validation("moderate"))
      .mockResolvedValueOnce(validation("strict"));
    const setCollectionValidation = vi.fn().mockReturnValueOnce(save.promise);
    const wrapper = mountValidation({ getCollectionValidation, setCollectionValidation });
    await flush();

    (wrapper.vm as any).submitApply();
    wrapper.find(".actions a").trigger("click");
    expect(getCollectionValidation).toHaveBeenCalledTimes(1);

    save.resolve();
    await flush();
    expect(getCollectionValidation).toHaveBeenCalledTimes(2);
    expect(wrapper.vm.$data.validationLevel).toEqual("strict");
  });

  it("loads once when nothing is refreshed", async () => {
    const getCollectionValidation = vi.fn().mockResolvedValue(validation("strict"));
    mountValidation({ getCollectionValidation });
    await flush();
    expect(getCollectionValidation).toHaveBeenCalledTimes(1);
  });
});
