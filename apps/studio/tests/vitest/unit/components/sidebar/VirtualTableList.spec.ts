import { describe, it, expect, vi, beforeEach } from "vitest";
import { shallowMount, createLocalVue } from "@vue/test-utils";
import Vuex from "vuex";
import VirtualTableList from "@/components/sidebar/core/table_list/VirtualTableList.vue";
import { HideEntityModule } from "@/store/modules/HideEntityModule";

const localVue = createLocalVue();
localVue.use(Vuex);

if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as any;
}

const VirtualListStub = {
  template: "<div />",
  props: ["dataSources", "dataKey", "dataComponent", "estimateSize", "keeps", "extraProps"],
};

function createStore(initialTables: any[] = []) {
  return new Vuex.Store({
    state: {
      database: "app_db",
      tables: initialTables,
      routines: [],
      usedConfig: { id: 1, workspaceId: 1, readOnlyMode: false },
      schemaTables: initialTables.length
        ? [
            { schema: "public", tables: initialTables.filter((t) => t.schema === "public"), routines: [] },
            { schema: "audit", tables: initialTables.filter((t) => t.schema === "audit"), routines: [] },
          ]
        : [],
    },
    getters: {
      dialect: () => "postgresql",
      dialectData: () => ({ disabledFeatures: {} }),
      isCommunity: () => false,
      defaultSchema: () => "public",
      schemaTables: (state: any) => state.schemaTables,
      minimalMode: () => false,
    },
    mutations: {
      setTablesAndSchemas(state: any, tables: any[]) {
        state.tables = tables;
        state.schemaTables = [
          { schema: "public", tables: tables.filter((t) => t.schema === "public"), routines: [] },
          { schema: "audit", tables: tables.filter((t) => t.schema === "audit"), routines: [] },
        ];
      },
    },
    modules: {
      hideEntities: {
        ...HideEntityModule,
        state: () => ({ entities: [], schemas: [] }),
      },
      pins: {
        namespaced: true,
        state: () => ({ pins: [] }),
      },
    },
  });
}

describe("VirtualTableList", () => {
  const sampleTables = [
    { name: "users", schema: "public", entityType: "table" },
    { name: "secrets", schema: "public", entityType: "table" },
    { name: "logs", schema: "audit", entityType: "table" },
  ];

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("does not mark generated before schemaTables arrives and keeps defaultSchema expanded when hidden state loads first", async () => {
    const store = createStore([]);

    const wrapper = shallowMount(VirtualTableList, {
      localVue,
      store,
      stubs: {
        VirtualList: VirtualListStub,
      },
      mocks: {
        $bksConfig: { ui: { tableList: { itemHeight: 24 } } },
        registerHandlers: vi.fn(),
        unregisterHandlers: vi.fn(),
        trigger: vi.fn(),
      },
    });

    // Hidden entities/schemas load before schemaTables arrives
    store.commit("hideEntities/set", {
      entities: [
        {
          id: 1,
          databaseName: "app_db",
          schemaName: "public",
          entityName: "secrets",
          entityType: "table",
          connectionId: 1,
          workspaceId: 1,
        },
      ],
      schemas: [
        {
          id: 2,
          name: "audit",
          databaseName: "app_db",
          connectionId: 1,
          workspaceId: 1,
        },
      ],
    });
    await wrapper.vm.$nextTick();

    expect((wrapper.vm as any).generated).toBe(false);

    // Now schemaTables finishes loading
    store.commit("setTablesAndSchemas", sampleTables);
    await wrapper.vm.$nextTick();

    const vm = wrapper.vm as any;
    expect(vm.generated).toBe(true);
    const publicSchema = vm.items.find((i: any) => i.type === "schema" && i.entity === "public");
    expect(publicSchema.expanded).toBe(true);
    expect(vm.displayItems.map((i: any) => i.key)).toEqual([
      "schema.public",
      "table.public.users",
    ]);
  });

  it("regenerates items and displayItems when hidden state changes after schemaTables has rendered", async () => {
    const store = createStore(sampleTables);

    const wrapper = shallowMount(VirtualTableList, {
      localVue,
      store,
      stubs: {
        VirtualList: VirtualListStub,
      },
      mocks: {
        $bksConfig: { ui: { tableList: { itemHeight: 24 } } },
        registerHandlers: vi.fn(),
        unregisterHandlers: vi.fn(),
        trigger: vi.fn(),
      },
    });

    const vm = wrapper.vm as any;
    vm.generateItems();
    vm.generateDisplayItems();

    expect(vm.displayItems.map((i: any) => i.key)).toEqual([
      "schema.public",
      "table.public.users",
      "table.public.secrets",
      "schema.audit",
    ]);

    store.commit("hideEntities/set", {
      entities: [
        {
          id: 1,
          databaseName: "app_db",
          schemaName: "public",
          entityName: "secrets",
          entityType: "table",
          connectionId: 1,
          workspaceId: 1,
        },
      ],
      schemas: [
        {
          id: 2,
          name: "audit",
          databaseName: "app_db",
          connectionId: 1,
          workspaceId: 1,
        },
      ],
    });
    await wrapper.vm.$nextTick();

    const publicSchema = vm.items.find((i: any) => i.type === "schema" && i.entity === "public");
    expect(publicSchema.expanded).toBe(true);
    expect(vm.displayItems.map((i: any) => i.key)).toEqual([
      "schema.public",
      "table.public.users",
    ]);
  });
});
