import { describe, it, expect, vi } from "vitest";
import Vue from "vue";
import TableTable from "@/components/tableview/TableTable.vue";
import { originalPrimaryKeys, orderPendingUpdates } from "@/components/tableview/pendingUpdates";

const methods = (TableTable as any).options.methods;

// A Tabulator row with stable cell objects, like the real thing
function makeRow(data: Record<string, any>) {
  const classList = () => ({ add: vi.fn(), remove: vi.fn() });
  const row: any = { invalidateForeignCache: vi.fn(), getElement: () => ({ classList: classList() }) };
  const cells = Object.keys(data).map((field) => {
    const cell: any = {
      value: data[field],
      old: data[field],
      getField: () => field,
      getValue: () => cell.value,
      getOldValue: () => cell.old,
      getRow: () => row,
      getElement: () => ({ classList: classList() }),
    };
    return cell;
  });
  row.getCells = () => cells;
  row.getCell = (field: string) => cells.find((c) => c.getField() === field);
  row.getData = () => Object.fromEntries(cells.map((c) => [c.getField(), c.value]));
  return row;
}

function makeCtx(primaryKeys: string[], columns: string[]) {
  const ctx: any = {
    primaryKeys,
    isPrimaryKey: (col: string) => primaryKeys.includes(col),
    selectedRow: null,
    selectedRowPosition: null,
    positionRowOf: () => 0,
    updateJsonViewer: vi.fn(),
    pendingChanges: { inserts: [], updates: [], deletes: [] },
    table: { name: "users", schema: "public", columns: columns.map((columnName) => ({ columnName })) },
    dialectData: { requireDataset: false, disabledFeatures: {} },
    database: "test",
    $set: Vue.set,
  };
  ctx.edit = (row: any, field: string, value: any) => {
    const cell = row.getCell(field);
    cell.old = cell.value;
    cell.value = value;
    methods.cellEdited.call(ctx, cell);
  };
  ctx.build = () => methods.buildPendingUpdates.call(ctx);
  return ctx;
}

describe("pendingUpdates — originalPrimaryKeys", () => {
  it("uses the pending update's old value for an edited primary key cell", () => {
    const row = makeRow({ id: "b", name: "x" });
    const idCell = row.getCell("id");
    const keys = originalPrimaryKeys([idCell], [{ cell: idCell, column: "id", value: "b", oldValue: "a", primaryKeys: [] }]);
    expect(keys).toEqual([{ column: "id", value: "a" }]);
  });

  it("uses Tabulator's old value for the cell being edited", () => {
    const row = makeRow({ id: "a" });
    const idCell = row.getCell("id");
    idCell.old = "a";
    idCell.value = "b";
    expect(originalPrimaryKeys([idCell], [], idCell)).toEqual([{ column: "id", value: "a" }]);
  });
});

describe("pendingUpdates — orderPendingUpdates", () => {
  const isPk = (c: string) => c === "org_id" || c === "member_id";

  it("runs other columns first and chains composite key updates", () => {
    const original = [{ column: "org_id", value: 1 }, { column: "member_id", value: 1 }];
    const ordered = orderPendingUpdates([
      { column: "org_id", value: 2, primaryKeys: original },
      { column: "role", value: "admin", primaryKeys: original },
      { column: "member_id", value: 5, primaryKeys: original },
    ], isPk);

    expect(ordered.map((u) => u.column)).toEqual(["role", "org_id", "member_id"]);
    expect(ordered[0].primaryKeys).toEqual(original);
    expect(ordered[1].primaryKeys).toEqual(original);
    expect(ordered[2].primaryKeys).toEqual([{ column: "org_id", value: 2 }, { column: "member_id", value: 1 }]);
  });

  it("keeps different rows apart", () => {
    const a = [{ column: "org_id", value: 1 }, { column: "member_id", value: 1 }];
    const b = [{ column: "org_id", value: 1 }, { column: "member_id", value: 2 }];
    const ordered = orderPendingUpdates([
      { column: "org_id", value: 9, primaryKeys: a },
      { column: "org_id", value: 8, primaryKeys: b },
    ], isPk);
    expect(ordered[0].primaryKeys).toEqual(a);
    expect(ordered[1].primaryKeys).toEqual(b);
  });
});

describe("TableTable.vue — editing primary keys", () => {
  it("finds the row by its original key when another column is edited after the key", () => {
    const ctx = makeCtx(["id"], ["id", "name"]);
    const row = makeRow({ id: "a", name: "x" });
    ctx.edit(row, "id", "b");
    ctx.edit(row, "name", "y");

    const updates = ctx.build();
    expect(updates.map((u: any) => [u.column, u.value, u.primaryKeys[0].value])).toEqual([
      ["name", "y", "a"],
      ["id", "b", "a"],
    ]);
  });

  it("cancels a key edited away and back again (A -> B -> A)", () => {
    const ctx = makeCtx(["id"], ["id", "name"]);
    const row = makeRow({ id: "a", name: "x" });
    ctx.edit(row, "id", "b");
    ctx.edit(row, "id", "a");
    expect(ctx.pendingChanges.updates).toEqual([]);
  });

  it("keeps one update per key cell, with its original value, when edited twice", () => {
    const ctx = makeCtx(["id"], ["id", "name"]);
    const row = makeRow({ id: "a", name: "x" });
    ctx.edit(row, "id", "b");
    ctx.edit(row, "id", "c");

    expect(ctx.pendingChanges.updates).toHaveLength(1);
    const [update] = ctx.pendingChanges.updates;
    expect(update.oldValue).toBe("a");
    expect(update.value).toBe("c");
    expect(update.primaryKeys).toEqual([{ column: "id", value: "a" }]);
  });

  it("deletes a row by its original key and drops its pending updates", () => {
    const ctx = makeCtx(["id"], ["id", "name"]);
    const row = makeRow({ id: "a", name: "x" });
    for (const cell of row.getCells()) cell.getColumn = () => ({ getDefinition: () => ({ dataType: "varchar" }) });
    ctx.edit(row, "id", "b");
    ctx.edit(row, "name", "y");

    ctx.$noty = { error: vi.fn() };
    ctx.hasPendingInserts = false;
    ctx.tabulator = { modules: { history: { action: vi.fn() } } };
    ctx.discardColumnUpdate = (u: any) => { u.cell.value = u.oldValue; };
    methods.addRowsToPendingDeletes.call(ctx, [row]);

    expect(ctx.pendingChanges.deletes.map((d: any) => d.primaryKeys)).toEqual([[{ column: "id", value: "a" }]]);
    expect(ctx.pendingChanges.updates).toEqual([]);
    expect(row.getData()).toEqual({ id: "a", name: "x" });
  });
});
