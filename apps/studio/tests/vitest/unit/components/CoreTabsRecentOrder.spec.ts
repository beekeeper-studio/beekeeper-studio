import { describe, it, expect, vi } from "vitest";
import CoreTabs from "@/components/CoreTabs.vue";

const methods = (CoreTabs as any).options.methods;

// Tab bar order is a, b, c, d. Most recently used first: c, a, d, b.
function buildTabs() {
  const tab = (id: number, minute: number) => ({ id, lastActive: new Date(2026, 0, 1, 0, minute) });
  return [tab(1, 30), tab(2, 10), tab(3, 40), tab(4, 20)];
}

function context(switchingOrder: string) {
  const tabs = buildTabs();
  let clock = 50;
  const vm: any = {
    tabItems: tabs,
    activeTab: tabs[2],
    recentTabCycle: null,
    $bksConfig: { ui: { tabs: { switchingOrder } } },
    $store: {
      dispatch: vi.fn((_name, entries) => entries.forEach((e) => { e.tab.lastActive = e.lastActive })),
    },
    // stands in for tabs/setActive, which stamps the tab
    setActiveTab(tab) {
      tab.lastActive = new Date(2026, 0, 1, 0, clock++);
      vm.activeTab = tab;
    },
    get activeIdx() { return tabs.indexOf(vm.activeTab); },
    get firstTab() { return tabs[0]; },
    get lastTab() { return tabs[tabs.length - 1]; },
  };
  for (const name of Object.keys(methods)) {
    if (!(name in vm)) vm[name] = methods[name].bind(vm);
  }
  return vm;
}

const press = (vm, times = 1) => {
  const ids = [];
  for (let i = 0; i < times; i++) {
    vm.switchToNextTab();
    ids.push(vm.activeTab.id);
  }
  return ids;
};

const release = (vm) => vm.endRecentTabCycle(new KeyboardEvent("keyup", { key: "Control" }));

describe("CoreTabs tab switching order", () => {
  it("follows the tab bar by default", () => {
    expect(press(context("displayed"), 3)).toEqual([4, 1, 2]);
  });

  it("walks back through recently used tabs while the modifier is held", () => {
    expect(press(context("recent"), 4)).toEqual([1, 4, 2, 3]);
  });

  it("goes the other way with the previous tab shortcut", () => {
    const vm = context("recent");

    vm.switchToPreviousTab();

    expect(vm.activeTab.id).toBe(2);
  });

  it("toggles between the last two tabs on separate presses", () => {
    const vm = context("recent");

    expect(press(vm)).toEqual([1]);
    release(vm);
    expect(press(vm)).toEqual([3]);
    release(vm);
    expect(press(vm)).toEqual([1]);
  });

  it("does not count tabs passed through as used", () => {
    const vm = context("recent");

    press(vm, 2); // through tab 1, stop on tab 4
    release(vm);

    // 4 is now the most recent, then 3, then 1
    expect(press(vm, 2)).toEqual([3, 1]);
  });

  it("keeps the walk going when another key is released", () => {
    const vm = context("recent");

    press(vm);
    vm.endRecentTabCycle(new KeyboardEvent("keyup", { key: "Tab", ctrlKey: true }));

    expect(press(vm)).toEqual([4]);
  });
});
