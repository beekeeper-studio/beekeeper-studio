import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
/**
 * Editing a value in the JSON viewer emits the whole column, parsed from the
 * editor's text. Anything the viewer hides (long strings, filtered out keys)
 * must survive that round trip, otherwise saving destroys data.
 */
import { createLocalVue, shallowMount } from "@vue/test-utils";
import Vuex from "vuex";
import JsonViewer from "@/components/sidebar/JsonViewer.vue";
import { binaryBufferOf, parseRowDataForJsonViewer, restoreFilteredProps } from "@/lib/data/jsonViewer";

vi.mock("@beekeeperstudio/ui-kit/vue/text-editor", () => ({
  default: { name: "TextEditor", render: (h: any) => h("div") },
}));

const LONG = "0123456789".repeat(10);

function mountViewer(propsData: Record<string, unknown>) {
  const localVue = createLocalVue();
  localVue.use(Vuex);
  const store = new Vuex.Store({
    getters: { isCommunity: () => false, expandFKDetailsByDefault: () => false },
  });
  return shallowMount(JsonViewer as any, {
    localVue,
    store,
    propsData: { dataId: 1, binaryEncoding: "hex", ...propsData },
    stubs: ["x-button", "x-menu", "x-menuitem", "x-label"],
  });
}

/** The editable range for a column, and the text the editor shows inside it. */
function rangeText(wrapper: any, id: string) {
  const range = wrapper.vm.editableRanges.find((r: any) => r.id === id);
  const lines = wrapper.vm.text.split("\n").slice(range.from.line, range.to.line + 1);
  lines[lines.length - 1] = lines[lines.length - 1].slice(0, range.to.ch);
  lines[0] = lines[0].slice(range.from.ch);
  return { range, text: lines.join("\n") };
}

/** Type an edit into a column without waiting for the debounced emit. */
function type(wrapper: any, id: string, from: string, to: string) {
  const { range, text } = rangeText(wrapper, id);
  expect(text).toContain(from);
  wrapper.vm.handleEditableRangeChange(range, text.replace(from, to));
}

/** Edit the column's text the way the editor does and return what is emitted. */
function edit(wrapper: any, id: string, from: string, to: string) {
  type(wrapper, id, from, to);
  vi.advanceTimersByTime(300);
  return wrapper.emitted("bks-json-value-change")[0][0];
}

describe("JsonViewer editing", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it.each([
    ["string", '"abc"', '"xyz"', { s: "xyz" }],
    ["number", '"n": 5', '"n": 6', { n: 6 }],
    ["boolean", "true", "false", { flag: false }],
    ["whitespace only", '"n": 5', '"n":  5', {}],
  ])("keeps untouched long strings intact when editing another value (%s)", (_name, from, to, changed) => {
    const data = { bigtext: LONG, nested: { big: LONG }, s: "abc", n: 5, flag: true };
    const wrapper = mountViewer({ value: { id: 1, data }, editablePaths: ["data"] });
    expect(edit(wrapper, "data", from as string, to as string)).toEqual({
      key: "data",
      value: { ...data, ...(changed as object) },
    });
  });

  it("keeps long strings intact when their key is renamed", () => {
    const wrapper = mountViewer({
      value: { data: { bigtext: LONG } },
      editablePaths: ["data"],
    });
    expect(edit(wrapper, "data", "bigtext", "renamed").value).toEqual({ renamed: LONG });
  });

  it("doesn't invent keys when a long string's key contains a dot", () => {
    const value = { data: { "a.b": LONG, short: "abc" } };
    const wrapper = mountViewer({ value, editablePaths: ["data"] });
    expect(edit(wrapper, "data", '"abc"', '"xyz"').value).toEqual({ "a.b": LONG, short: "xyz" });
    expect(JSON.parse((mountViewer({ value }) as any).vm.text)).toEqual(value);
  });

  it("keeps keys hidden by the filter", () => {
    const wrapper = mountViewer({
      value: { data: { hidden: 1, short: "abc", nested: { short: 2, other: LONG } } },
      editablePaths: ["data"],
      filter: "short",
    });
    expect((wrapper.vm as any).text).not.toContain("hidden");
    expect(edit(wrapper, "data", '"abc"', '"xyz"').value).toEqual({
      hidden: 1, short: "xyz", nested: { short: 2, other: LONG },
    });
  });

  it("doesn't confuse a hidden dotted key with a visible nested one", () => {
    const original = { "a.b": 1, a: { b: 2 } };
    expect(restoreFilteredProps({ a: { b: 3 } }, original, { a: { b: 2 } }))
      .toEqual({ "a.b": 1, a: { b: 3 } });
  });

  it("still deletes a visible key while a filter is active", () => {
    const wrapper = mountViewer({
      value: { data: { hidden: 1, short: "abc", short2: 2 } },
      editablePaths: ["data"],
      filter: "short",
    });
    expect(edit(wrapper, "data", /"short": "abc",\s*/.exec((wrapper.vm as any).text)![0], "").value)
      .toEqual({ hidden: 1, short2: 2 });
  });

  it("still collapses long strings in editable columns behind Show more", () => {
    const wrapper = mountViewer({
      value: { data: { bigtext: LONG, short: "abc" } },
      editablePaths: ["data"],
    });
    const vm = wrapper.vm as any;
    expect(vm.markers).toHaveLength(1);

    const el = vm.markers[0].decoration.spec.widget.toDOM();
    // jsdom has no innerText, so this reads back what the widget assigned
    expect(el.querySelector(".more").innerText).toBe("Show more");
    expect(el.innerText).not.toContain(LONG);
    el.click();
    expect(vm.markers).toHaveLength(0);
    expect(vm.text).toContain(LONG);
  });
});

/**
 * More of the same round trip, in the corners: values that are awkward to
 * collapse, filters over unusual keys, and edits that overlap another change.
 */
describe("JsonViewer editing: collapsed values", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it.each([
    ["quotes and backslashes", 'say "hi" \\ and "bye" '.repeat(4)],
    ["newlines and tabs", "line one\nline two\tindented\n".repeat(4)],
    ["an emoji on the cut", "x".repeat(29) + "😀" + "y".repeat(20)],
    ["non-latin text", "日本語のテキスト".repeat(8)],
    ["exactly one over the limit", "x".repeat(31)],
  ])("keeps a long string with %s", (_name, long) => {
    const data = { big: long, short: "abc" };
    const wrapper = mountViewer({ value: { data }, editablePaths: ["data"] });
    // it is collapsed, and collapsing it didn't throw
    expect((wrapper.vm as any).markers).toHaveLength(1);
    expect(edit(wrapper, "data", '"abc"', '"xyz"').value).toEqual({ big: long, short: "xyz" });
  });

  it("keeps a long string inside an array, which is never collapsed", () => {
    const data = { items: [{ note: LONG }, LONG], short: "abc" };
    const wrapper = mountViewer({ value: { data }, editablePaths: ["data"] });
    expect(edit(wrapper, "data", '"abc"', '"xyz"').value).toEqual({ ...data, short: "xyz" });
  });

  it("keeps long strings under numeric keys", () => {
    const data = { "2024": { note: LONG }, "7": LONG, short: "abc" };
    const wrapper = mountViewer({ value: { data }, editablePaths: ["data"] });
    expect((wrapper.vm as any).markers).toHaveLength(2);
    expect(edit(wrapper, "data", '"abc"', '"xyz"').value).toEqual({ ...data, short: "xyz" });
  });

  it("keeps a long string that was expanded with Show more", () => {
    const data = { big: LONG, other: LONG, short: "abc" };
    const wrapper = mountViewer({ value: { data }, editablePaths: ["data"] });
    const vm = wrapper.vm as any;
    vm.markers[0].decoration.spec.widget.toDOM().click();
    expect(vm.markers).toHaveLength(1);
    expect(edit(wrapper, "data", '"abc"', '"xyz"').value).toEqual({ ...data, short: "xyz" });
  });

  it("emits the whole string when the long value is the column itself", () => {
    const wrapper = mountViewer({ value: { note: LONG, n: 1 }, editablePaths: ["note", "n"] });
    expect(edit(wrapper, "note", "0123", "X123")).toEqual({ key: "note", value: "X" + LONG.slice(1) });
  });

  it("keeps binary values nested in an edited column", () => {
    const blob = new Uint8Array(64).fill(0xab);
    const wrapper = mountViewer({ value: { doc: { blob, note: "abc" } }, editablePaths: ["doc"] });
    const emitted = edit(wrapper, "doc", '"abc"', '"xyz"').value;
    expect(emitted.note).toBe("xyz");
    // 64 bytes went in. Whether they come back as bytes or as text, the 15
    // byte preview the viewer shows must not be what gets saved.
    const bytes = binaryBufferOf(emitted.blob)?.byteLength ?? String(emitted.blob).length / 2;
    expect(bytes).toBe(64);
  });

  it("doesn't round a number JavaScript can't hold when another value is edited", () => {
    const row = parseRowDataForJsonViewer(
      { data: '{"order_id": 12345678901234567890, "status": "draft"}' },
      [{ field: "data", dataType: "jsonb" }]
    );
    const wrapper = mountViewer({ value: row, editablePaths: ["data"] });
    const saved = JSON.stringify(edit(wrapper, "data", '"draft"', '"final"').value);
    expect(saved).toContain("12345678901234567890");
  });
});

describe("JsonViewer editing: filters", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("keeps hidden keys and long strings together", () => {
    const data = { hidden: LONG, short: "abc", nested: { short: LONG, other: LONG } };
    const wrapper = mountViewer({ value: { data }, editablePaths: ["data"], filter: "short" });
    expect(edit(wrapper, "data", '"abc"', '"xyz"').value).toEqual({ ...data, short: "xyz" });
  });

  it("keeps hidden keys with a regex filter", () => {
    const data = { hidden: 1, short: "abc", shorter: 2 };
    const wrapper = mountViewer({ value: { data }, editablePaths: ["data"], filter: "/^data\\.short$/" });
    expect((wrapper.vm as any).text).not.toContain("shorter");
    expect(edit(wrapper, "data", '"abc"', '"xyz"').value).toEqual({ ...data, short: "xyz" });
  });

  it("keeps hidden keys when a key is added or renamed", () => {
    const data = { hidden: 1, short: "abc", nested: { short: 2, other: 3 } };
    const added = mountViewer({ value: { data }, editablePaths: ["data"], filter: "short" });
    expect(edit(added, "data", '"short": "abc"', '"short": "abc", "extra": true').value)
      .toEqual({ ...data, extra: true });

    const renamed = mountViewer({ value: { data }, editablePaths: ["data"], filter: "short" });
    expect(edit(renamed, "data", '"short": "abc"', '"brief": "abc"').value)
      .toEqual({ hidden: 1, nested: { short: 2, other: 3 }, brief: "abc" });
  });

  it("keeps hidden keys next to an array", () => {
    const data = { hidden: 1, shortlist: [{ a: 1 }, { a: 2 }] };
    const wrapper = mountViewer({ value: { data }, editablePaths: ["data"], filter: "short" });
    expect(edit(wrapper, "data", '"a": 2', '"a": 3').value)
      .toEqual({ hidden: 1, shortlist: [{ a: 1 }, { a: 3 }] });
  });

  it("only edits the column that was edited", () => {
    const value = { a: { hidden: 1, short: "abc" }, b: { hidden: 2, short: "abc" } };
    const wrapper = mountViewer({ value, editablePaths: ["a", "b"], filter: "short" });
    expect(edit(wrapper, "b", '"abc"', '"xyz"')).toEqual({ key: "b", value: { hidden: 2, short: "xyz" } });
  });

  // Objects keyed by a year, an id or an index are common in JSON columns.
  const byYear = {
    "2024": { total: 5, note: "first year" },
    "2025": { total: 7, note: "second year" },
    label: "yearly totals",
  };

  it("shows an object with numeric keys as an object", () => {
    const wrapper = mountViewer({ value: { data: byYear }, editablePaths: ["data"], filter: "total" });
    expect(JSON.parse((wrapper.vm as any).text)).toEqual({
      data: { "2024": { total: 5 }, "2025": { total: 7 } },
    });
  });

  it("keeps an object with numeric keys an object when it is edited", () => {
    const wrapper = mountViewer({ value: { data: byYear }, editablePaths: ["data"], filter: "total" });
    expect(edit(wrapper, "data", '"total": 5', '"total": 6').value).toEqual({
      ...byYear,
      "2024": { total: 6, note: "first year" },
    });
  });

  it("keeps hidden keys next to a numeric key", () => {
    const data = { "0": { name: "a" }, "1": { name: "b" }, meta: "x" };
    const wrapper = mountViewer({ value: { data }, editablePaths: ["data"], filter: "name" });
    expect(edit(wrapper, "data", '"a"', '"z"').value).toEqual({ ...data, "0": { name: "z" } });
  });

  it("restores a hidden key named __proto__", () => {
    const original = JSON.parse('{"__proto__": {"x": 1}, "a": 1}');
    const restored = restoreFilteredProps({ a: 2 }, original, { a: 1 });
    expect(JSON.stringify(restored)).toBe('{"__proto__":{"x":1},"a":2}');
  });
});

/**
 * The emit is debounced, so an edit is handed over a moment after it was typed.
 * Whatever changes in that moment must not change what the edit means.
 */
describe("JsonViewer editing: changes before the edit is emitted", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("keeps hidden keys when the filter is cleared right after the edit", async () => {
    const data = { hidden: 1, short: "abc" };
    const wrapper = mountViewer({ value: { data }, editablePaths: ["data"], filter: "short" });
    type(wrapper, "data", '"abc"', '"xyz"');
    await wrapper.setProps({ filter: "" });
    vi.advanceTimersByTime(300);
    expect(wrapper.emitted("bks-json-value-change")![0][0].value).toEqual({ hidden: 1, short: "xyz" });
  });

  it("doesn't hand one row's edit to the next row", async () => {
    const rowA = { id: 1, data: { status: "draft", note: "row A" } };
    const rowB = { id: 2, data: { status: "final", note: "row B" } };
    const wrapper = mountViewer({ dataId: 1, value: rowA, editablePaths: ["data"] });
    type(wrapper, "data", '"draft"', '"done"');
    await wrapper.setProps({ dataId: 2, value: rowB });
    vi.advanceTimersByTime(300);
    // The table applies this event to whichever row is selected when it
    // arrives. Dropping row A's edit is safe, and so is saying it is row A's.
    const events = (wrapper.emitted("bks-json-value-change") ?? []).map(([e]: any) => e);
    expect(events.filter((e: any) => e.dataId !== 1)).toEqual([]);
  });

  it("emits every column edited in the same moment", () => {
    // e.g. Replace All in the editor's search panel touching two columns
    const value = { a: { status: "draft" }, b: { status: "draft" } };
    const wrapper = mountViewer({ value, editablePaths: ["a", "b"] });
    type(wrapper, "a", "draft", "final");
    type(wrapper, "b", "draft", "final");
    vi.advanceTimersByTime(300);
    const keys = (wrapper.emitted("bks-json-value-change") ?? []).map(([e]: any) => e.key);
    expect(keys.sort()).toEqual(["a", "b"]);
  });
});
