import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import CoreTabs from "@/components/CoreTabs.vue";

// Exercise the methods directly - mounting CoreTabs would drag in the whole
// tab surface.
const { dropDatabaseElement, completeDeleteAction } = (CoreTabs as any).options.methods;

function context() {
  return {
    modalName: "dropTruncateModal",
    $modal: { show: vi.fn(), hide: vi.fn() },
    $nextTick: (callback: () => Promise<void>) => { context.pending = callback(); },
    $noty: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
    $store: { dispatch: vi.fn() },
    connection: {
      dropElement: vi.fn().mockResolvedValue(undefined),
      truncateElement: vi.fn().mockResolvedValue(undefined),
    },
    invalidateTableLength: vi.fn().mockResolvedValue(undefined),
    invalidateSchemaTableLengths: vi.fn().mockResolvedValue(undefined),
  } as Record<string, any>;
}
context.pending = Promise.resolve() as Promise<void>;

async function confirm(vm: Record<string, any>) {
  completeDeleteAction.call(vm);
  await context.pending;
}

describe("CoreTabs drop and truncate", () => {
  beforeEach(() => {
    context.pending = Promise.resolve();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // The schema context menu's item is the schema name itself
  it("drops the schema picked in the sidebar", async () => {
    const vm = context();

    dropDatabaseElement.call(vm, { item: "reporting", action: "drop" });

    expect(vm.dbElement).toBe("reporting");
    expect(vm.dbEntityType).toBe("schema");
    expect(vm.$modal.show).toHaveBeenCalledWith(vm.modalName);
    expect(vm.connection.dropElement).not.toHaveBeenCalled();

    await confirm(vm);
    vi.runAllTimers();

    expect(vm.connection.dropElement).toHaveBeenCalledTimes(1);
    expect(vm.connection.dropElement).toHaveBeenCalledWith("reporting", "SCHEMA", undefined);
    expect(vm.invalidateSchemaTableLengths).toHaveBeenCalledWith("reporting");
    expect(vm.invalidateTableLength).not.toHaveBeenCalled();
    expect(vm.$store.dispatch).toHaveBeenCalledWith("updateTables");
    expect(vm.$noty.success).toHaveBeenCalled();
  });

  it("shows the database error when the schema can't be dropped", async () => {
    const vm = context();
    vm.connection.dropElement.mockRejectedValue(
      Object.assign(new Error("cannot drop schema reporting because other objects depend on it"), {
        hint: "Use DROP ... CASCADE to drop the dependent objects too.",
      })
    );

    dropDatabaseElement.call(vm, { item: "reporting", action: "drop" });
    await confirm(vm);
    vi.runAllTimers();

    expect(vm.$noty.error.mock.calls[0][0]).toContain("other objects depend on it");
    expect(vm.$noty.error.mock.calls[0][0]).toContain("CASCADE");
    expect(vm.$noty.success).not.toHaveBeenCalled();
    expect(vm.invalidateSchemaTableLengths).not.toHaveBeenCalled();
    expect(vm.$store.dispatch).not.toHaveBeenCalled();
  });

  it("refuses to truncate a schema", async () => {
    const vm = context();

    dropDatabaseElement.call(vm, { item: "reporting", action: "truncate" });
    await confirm(vm);

    expect(vm.dbElement).toBe("reporting");
    expect(vm.$noty.warning).toHaveBeenCalled();
    expect(vm.connection.truncateElement).not.toHaveBeenCalled();
    expect(vm.connection.dropElement).not.toHaveBeenCalled();
  });

  it.each([
    ["table", "TABLE"],
    ["view", "VIEW"],
  ])("drops a %s in its schema", async (entityType, element) => {
    const vm = context();
    const item = { name: "users", schema: "reporting", entityType };

    dropDatabaseElement.call(vm, { item, action: "drop" });
    await confirm(vm);

    expect(vm.dbElement).toBe("users");
    expect(vm.connection.dropElement).toHaveBeenCalledWith("users", element, "reporting");
    expect(vm.invalidateTableLength).toHaveBeenCalledWith(item);
    expect(vm.invalidateSchemaTableLengths).not.toHaveBeenCalled();
  });
});
