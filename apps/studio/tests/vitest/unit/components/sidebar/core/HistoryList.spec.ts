import { describe, it, expect, vi } from "vitest";
import { mount } from "@vue/test-utils";
import Vue from "vue";
import Vuex from "vuex";
import TimeAgo from "javascript-time-ago";
import en from "javascript-time-ago/locale/en";
import HistoryList from "@/components/sidebar/core/HistoryList.vue";

Vue.use(Vuex);
try {
  TimeAgo.addLocale(en);
} catch {
  // Another spec in this worker may already have registered the locale.
}

type HistoryQuery = {
  id: number;
  text?: string;
  excerpt: string;
  connectionId: number;
  updatedAt: Date;
  numberOfRecords?: number;
};

function createQuery(overrides: Partial<HistoryQuery> & Pick<HistoryQuery, "id" | "excerpt">): HistoryQuery {
  return {
    text: overrides.text ?? overrides.excerpt,
    connectionId: 1,
    updatedAt: new Date("2026-06-01T00:00:00Z"),
    numberOfRecords: 2,
    ...overrides,
  };
}

function mountHistory(items: HistoryQuery[], options: {
  usedConfig?: { id: number } | null;
  confirm?: ReturnType<typeof vi.fn>;
  openMenu?: ReturnType<typeof vi.fn>;
} = {}) {
  const confirm = options.confirm ?? vi.fn().mockResolvedValue(true);
  const openMenu = options.openMenu ?? vi.fn();
  const remove = vi.fn(async ({ state }, item: HistoryQuery) => {
    state.items = state.items.filter((row: HistoryQuery) => row.id !== item.id);
  });
  const store = new Vuex.Store({
    state: {
      usedConfig: options.usedConfig === undefined ? { id: 1 } : options.usedConfig,
    },
    modules: {
      data: {
        namespaced: true,
        modules: {
          usedQueries: {
            namespaced: true,
            state: {
              items,
              loading: false,
              error: null,
            },
            actions: {
              remove,
              load: vi.fn(),
            },
          },
        },
      },
    },
  });
  const wrapper = mount(HistoryList, {
    store,
    stubs: { ErrorAlert: true, SidebarLoading: true },
    mocks: {
      $confirm: confirm,
      $bks: { openMenu },
    },
  });
  return { wrapper, store, remove, confirm, openMenu };
}

const visibleIds = (wrapper) =>
  wrapper.findAll("[data-testid^='history-item-']").wrappers.map((node) => node.attributes("data-testid"));

async function flush() {
  await Vue.nextTick();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await Vue.nextTick();
}

describe("HistoryList search", () => {
  const items = [
    createQuery({ id: 1, excerpt: "select alpha from widgets", connectionId: 1 }),
    createQuery({ id: 2, excerpt: "select beta from widgets", connectionId: 1 }),
    createQuery({
      id: 3,
      excerpt: "select * from users where name = ",
      text: "select * from users where name = 'secret-token'",
      connectionId: 1,
    }),
    createQuery({ id: 4, excerpt: "select gamma from other_db", connectionId: 2 }),
  ];

  it("filters by query text as the user types, ignoring case", async () => {
    const { wrapper } = mountHistory(items);

    expect(visibleIds(wrapper)).toEqual(["history-item-1", "history-item-2", "history-item-3"]);

    await wrapper.find("[data-testid='history-filter']").setValue("ALPHA");
    await Vue.nextTick();

    expect(visibleIds(wrapper)).toEqual(["history-item-1"]);
    expect(wrapper.text()).not.toContain("select beta");
  });

  it("matches the full query text when it is present, not only the visible excerpt", async () => {
    const { wrapper } = mountHistory(items);

    await wrapper.find("[data-testid='history-filter']").setValue("secret-token");
    await Vue.nextTick();

    expect(visibleIds(wrapper)).toEqual(["history-item-3"]);
  });

  it("does not match result counts or other row metadata", async () => {
    const { wrapper } = mountHistory(items);

    await wrapper.find("[data-testid='history-filter']").setValue("Results");
    await Vue.nextTick();

    expect(wrapper.find("[data-testid='history-empty']").text()).toContain('No queries match "Results"');
    expect(visibleIds(wrapper)).toEqual([]);
  });

  it("shows an empty state when nothing matches and restores the list when cleared", async () => {
    const { wrapper } = mountHistory(items);

    await wrapper.find("[data-testid='history-filter']").setValue("zzz");
    await Vue.nextTick();

    expect(wrapper.find("[data-testid='history-empty']").text()).toContain('No queries match "zzz"');
    expect(wrapper.find("[data-testid='history-select-all']").exists()).toBe(false);

    await wrapper.find("[data-testid='history-filter-clear']").trigger("click");
    await Vue.nextTick();

    expect(visibleIds(wrapper)).toEqual(["history-item-1", "history-item-2", "history-item-3"]);
    expect(wrapper.find("[data-testid='history-empty']").exists()).toBe(false);
  });

  it("keeps Show all connection scoping and still searches within it", async () => {
    const { wrapper } = mountHistory(items);

    await wrapper.find("#show-all-history-checkbox").setChecked(true);
    await Vue.nextTick();
    expect(visibleIds(wrapper)).toEqual([
      "history-item-1",
      "history-item-2",
      "history-item-3",
      "history-item-4",
    ]);

    await wrapper.find("[data-testid='history-filter']").setValue("gamma");
    await Vue.nextTick();
    expect(visibleIds(wrapper)).toEqual(["history-item-4"]);

    await wrapper.find("#show-all-history-checkbox").setChecked(false);
    await Vue.nextTick();
    expect(wrapper.find("[data-testid='history-empty']").text()).toContain('No queries match "gamma"');
  });

  it("shows the existing empty history state when there is nothing to search", () => {
    const { wrapper } = mountHistory([]);

    expect(wrapper.find("[data-testid='history-empty']").text()).toContain("No recent queries");
    expect(wrapper.find("[data-testid='history-filter']").exists()).toBe(true);
  });

  it("shows no connection history until Show all is enabled for an unsaved connection", async () => {
    const { wrapper } = mountHistory(items, { usedConfig: null });

    expect(wrapper.find("[data-testid='history-empty']").text()).toContain("No recent queries");

    await wrapper.find("#show-all-history-checkbox").setChecked(true);
    await Vue.nextTick();

    expect(visibleIds(wrapper)).toHaveLength(4);
  });
});

describe("HistoryList deletion", () => {
  const items = () => [
    createQuery({ id: 1, excerpt: "select alpha", connectionId: 1 }),
    createQuery({ id: 2, excerpt: "select beta", connectionId: 1 }),
    createQuery({ id: 3, excerpt: "select gamma", connectionId: 1 }),
  ];

  it("deletes only the selected entries after confirmation", async () => {
    const { wrapper, remove, confirm, store } = mountHistory(items());

    await wrapper.find("[data-testid='history-check-1']").trigger("click");
    await wrapper.find("[data-testid='history-check-3']").trigger("click");
    expect(wrapper.find("[data-testid='history-bulk-toolbar']").exists()).toBe(true);

    await wrapper.find("[data-testid='history-bulk-remove']").trigger("click");
    await flush();

    expect(confirm).toHaveBeenCalledWith(
      "Delete 2 history queries?",
      undefined,
      { variant: "danger" }
    );
    expect(remove).toHaveBeenCalledTimes(2);
    expect(store.state["data"].usedQueries.items.map((item) => item.id)).toEqual([2]);
    expect(visibleIds(wrapper)).toEqual(["history-item-2"]);
    expect(wrapper.vm.checkedHistoryQueries).toEqual([]);
    expect(wrapper.find("[data-testid='history-bulk-toolbar']").isVisible()).toBe(false);
  });

  it("leaves history and the selection in place when confirmation is cancelled", async () => {
    const confirm = vi.fn().mockResolvedValue(false);
    const { wrapper, remove } = mountHistory(items(), { confirm });

    await wrapper.find("[data-testid='history-check-1']").trigger("click");
    await wrapper.find("[data-testid='history-check-2']").trigger("click");
    await wrapper.find("[data-testid='history-bulk-remove']").trigger("click");
    await flush();

    expect(remove).not.toHaveBeenCalled();
    expect(visibleIds(wrapper)).toEqual(["history-item-1", "history-item-2", "history-item-3"]);
    expect(wrapper.vm.checkedHistoryQueries.map((item) => item.id)).toEqual([1, 2]);
  });

  it("still deletes a single entry from the context menu without confirmation", async () => {
    const { wrapper, remove, confirm, openMenu, store } = mountHistory(items());

    await wrapper.find("[data-testid='history-item-2']").trigger("contextmenu");
    const menu = openMenu.mock.calls[0][0];
    await menu.options[0].handler({ item: menu.item });
    await flush();

    expect(confirm).not.toHaveBeenCalled();
    expect(remove).toHaveBeenCalledTimes(1);
    expect(remove.mock.calls[0][1].id).toBe(2);
    expect(store.state["data"].usedQueries.items.map((item) => item.id)).toEqual([1, 3]);
    expect(visibleIds(wrapper)).toEqual(["history-item-1", "history-item-3"]);
  });

  it("deletes one checked entry from the toolbar without a confirmation dialog", async () => {
    const { wrapper, remove, confirm } = mountHistory(items());

    await wrapper.find("[data-testid='history-check-2']").trigger("click");
    await wrapper.find("[data-testid='history-bulk-remove']").trigger("click");
    await flush();

    expect(confirm).not.toHaveBeenCalled();
    expect(remove).toHaveBeenCalledTimes(1);
    expect(visibleIds(wrapper)).toEqual(["history-item-1", "history-item-3"]);
    expect(wrapper.find("[data-testid='history-bulk-toolbar']").isVisible()).toBe(false);
  });

  it("deletes only the context-menu row when other rows are also selected", async () => {
    const { wrapper, remove, confirm, openMenu } = mountHistory(items());

    await wrapper.find("[data-testid='history-check-1']").trigger("click");
    await wrapper.find("[data-testid='history-check-2']").trigger("click");
    await wrapper.find("[data-testid='history-item-1']").trigger("contextmenu");
    const menu = openMenu.mock.calls[0][0];
    await menu.options[0].handler({ item: menu.item });
    await flush();

    expect(confirm).not.toHaveBeenCalled();
    expect(remove).toHaveBeenCalledTimes(1);
    expect(remove.mock.calls[0][1].id).toBe(1);
    expect(visibleIds(wrapper)).toEqual(["history-item-2", "history-item-3"]);
    expect(wrapper.vm.checkedHistoryQueries.map((item) => item.id)).toEqual([2]);
  });
});

describe("HistoryList selection", () => {
  const items = [
    createQuery({ id: 1, excerpt: "select alpha from widgets", connectionId: 1 }),
    createQuery({ id: 2, excerpt: "select beta from widgets", connectionId: 1 }),
    createQuery({ id: 3, excerpt: "select gamma from other_db", connectionId: 2 }),
  ];

  it("selects only the queries currently shown", async () => {
    const { wrapper } = mountHistory(items);

    await wrapper.find("[data-testid='history-select-all']").trigger("click");
    await Vue.nextTick();

    expect(wrapper.vm.checkedHistoryQueries.map((item) => item.id)).toEqual([1, 2]);

    await wrapper.find("#show-all-history-checkbox").setChecked(true);
    await Vue.nextTick();
    await wrapper.find("[data-testid='history-bulk-cancel']").trigger("click");
    await wrapper.find("[data-testid='history-select-all']").trigger("click");
    await Vue.nextTick();

    expect(wrapper.vm.checkedHistoryQueries.map((item) => item.id)).toEqual([1, 2, 3]);
  });

  it("drops hidden entries from the selection when the filter changes", async () => {
    const { wrapper } = mountHistory(items);

    await wrapper.find("[data-testid='history-check-1']").trigger("click");
    await wrapper.find("[data-testid='history-check-2']").trigger("click");
    expect(wrapper.find("[data-testid='history-select-all']").element).toMatchObject({
      checked: true,
      indeterminate: false,
    });

    await wrapper.find("[data-testid='history-filter']").setValue("alpha");
    await Vue.nextTick();

    expect(wrapper.vm.checkedHistoryQueries.map((item) => item.id)).toEqual([1]);
    expect(wrapper.find("[data-testid='history-select-all']").element).toMatchObject({
      checked: true,
      indeterminate: false,
    });

    await wrapper.find("[data-testid='history-filter']").setValue("missing");
    await Vue.nextTick();

    expect(wrapper.vm.checkedHistoryQueries).toEqual([]);
    expect(wrapper.find("[data-testid='history-bulk-toolbar']").isVisible()).toBe(false);
    expect(wrapper.find("[data-testid='history-empty']").text()).toContain('No queries match "missing"');
  });

  it("clears a selection from another connection when Show all is turned off", async () => {
    const { wrapper } = mountHistory(items);

    await wrapper.find("#show-all-history-checkbox").setChecked(true);
    await Vue.nextTick();
    await wrapper.find("[data-testid='history-check-3']").trigger("click");
    expect(wrapper.vm.checkedHistoryQueries.map((item) => item.id)).toEqual([3]);

    await wrapper.find("#show-all-history-checkbox").setChecked(false);
    await Vue.nextTick();

    expect(wrapper.vm.checkedHistoryQueries).toEqual([]);
    expect(visibleIds(wrapper)).toEqual(["history-item-1", "history-item-2"]);
  });

  it("marks select-all indeterminate when only some visible entries are checked", async () => {
    const { wrapper } = mountHistory(items);

    await wrapper.find("[data-testid='history-check-1']").trigger("click");
    await Vue.nextTick();

    const selectAll = wrapper.find("[data-testid='history-select-all']").element as HTMLInputElement;
    expect(selectAll.checked).toBe(false);
    expect(selectAll.indeterminate).toBe(true);

    await wrapper.find("[data-testid='history-bulk-cancel']").trigger("click");
    await Vue.nextTick();

    expect(wrapper.vm.checkedHistoryQueries).toEqual([]);
    expect(selectAll.indeterminate).toBe(false);
  });
});
