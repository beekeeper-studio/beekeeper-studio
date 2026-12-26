import { describe, it, expect, vi } from "vitest";
import { shallowMount, createLocalVue } from "@vue/test-utils";
import Vuex from "vuex";
import ImportFile from "@/components/importtable/ImportFile.vue";
import ErrorAlert from "@/components/common/ErrorAlert.vue";

const localVue = createLocalVue();
localVue.use(Vuex);

function mountImportFile(getSheets: () => Promise<string[]>) {
  const store = new Vuex.Store({
    state: { defaultSchema: "dbo", connection: {} } as any,
    modules: {
      imports: {
        namespaced: true,
        state: { tablesToImport: new Map() },
        getters: { getImportOptions: () => vi.fn() },
      },
    },
  });

  const send = vi.fn(async (name: string) => {
    if (name === "import/init") return "import-1";
    if (name === "import/excel/getSheets") return await getSheets();
    if (name === "import/getAutodetectedSettings") return {};
    return false;
  });

  return shallowMount(ImportFile, {
    localVue,
    store,
    propsData: { stepperProps: { tabId: 1 } },
    mocks: { $util: { send } },
    stubs: { "x-switch": true },
  });
}

describe("ImportFile", () => {
  it("shows an error and blocks the next step when the xlsx file can't be read", async () => {
    const getSheets = vi.fn().mockRejectedValueOnce(new Error("The file is too large"));
    const wrapper = mountImportFile(getSheets);

    await wrapper.setData({ fileName: "/tmp/large.xlsx" });
    await vi.waitFor(() => expect(wrapper.emitted("change")).toHaveLength(1));

    expect(wrapper.findComponent(ErrorAlert).props("error").message).toBe("The file is too large");
    expect((wrapper.vm as any).canContinue()).toBe(false);
  });

  it("clears the error when a readable file is chosen", async () => {
    const getSheets = vi.fn()
      .mockRejectedValueOnce(new Error("The file is too large"))
      .mockResolvedValueOnce(["Sheet1"]);
    const wrapper = mountImportFile(getSheets);

    await wrapper.setData({ fileName: "/tmp/large.xlsx" });
    await vi.waitFor(() => expect(wrapper.emitted("change")).toHaveLength(1));
    await wrapper.setData({ fileName: "/tmp/small.xlsx" });
    await vi.waitFor(() => expect(wrapper.emitted("change")).toHaveLength(2));

    expect(wrapper.findComponent(ErrorAlert).exists()).toBe(false);
    expect((wrapper.vm as any).canContinue()).toBe(true);
  });
});
