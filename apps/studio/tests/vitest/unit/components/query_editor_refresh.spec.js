import { describe, expect, it, vi } from "vitest";
import TabQueryEditor from "@/components/TabQueryEditor.vue";

/** Runs the query and returns the actions it dispatched to reload the sidebar. */
async function sidebarReloads(query) {
  const dispatch = vi.fn();
  const ctx = {
    identifyDialect: "psql",
    deparameterizedQuery: query,
    tab: { id: "tab-1", title: "Query" },
    usedConfig: {},
    connection: {
      query: async () => ({ execute: async () => [{ rows: [], fields: [] }] }),
    },
    maybeCloseWarningNoty: vi.fn(),
    updateTab: vi.fn(),
    $modal: { hide: vi.fn() },
    $store: { state: {}, dispatch },
    $tour: { start: vi.fn() },
  };

  await TabQueryEditor.methods.submitQuery.call(ctx, query);

  expect(ctx.error).toBeNull();
  return dispatch.mock.calls.map(([action]) => action);
}

describe("query editor sidebar refresh", () => {
  it.each([
    ["CREATE SCHEMA reports"],
    ["DROP SCHEMA reports CASCADE"],
    ["SELECT 1; CREATE SCHEMA IF NOT EXISTS reports"],
  ])("reloads tables and routines after %s", async (query) => {
    expect(await sidebarReloads(query)).toEqual(["updateTables", "updateRoutines"]);
  });

  it("reloads only the tables after CREATE TABLE", async () => {
    expect(await sidebarReloads("CREATE TABLE reports (id int)")).toEqual(["updateTables"]);
  });

  it("reloads nothing after a SELECT", async () => {
    expect(await sidebarReloads("SELECT * FROM reports")).toEqual([]);
  });
});
