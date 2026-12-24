import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
/**
 * Editing a value in the JSON viewer emits the whole column, parsed from the
 * editor's text. Anything the viewer hides (long strings, filtered out keys)
 * must survive that round trip, otherwise saving destroys data.
 */
import { createLocalVue, shallowMount } from "@vue/test-utils";
import Vuex from "vuex";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import JsonViewer from "@/components/sidebar/JsonViewer.vue";
import { restoreFilteredProps } from "@/lib/data/jsonViewer";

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
    propsData: { dataId: "1", dataPos: 1, binaryEncoding: "hex", ...propsData },
    stubs: ["x-button", "x-menu", "x-menuitem", "x-label"],
  });
}

/** Edit the column's text the way the editor does and return what is emitted. */
function edit(wrapper: any, id: string, from: string, to: string) {
  const range = wrapper.vm.editableRanges.find((r: any) => r.id === id);
  const lines = wrapper.vm.text.split("\n").slice(range.from.line, range.to.line + 1);
  lines[lines.length - 1] = lines[lines.length - 1].slice(0, range.to.ch);
  lines[0] = lines[0].slice(range.from.ch);
  const text = lines.join("\n");
  expect(text).toContain(from);

  wrapper.vm.handleEditableRangeChange(range, text.replace(from, to));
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
      rowId: "1",
      rowPos: 1,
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

  it("keeps numeric keys and hidden siblings when editing while filtered", () => {
    const doc = {
      1: { total: 5, note: "first" },
      2: { total: 7, note: "second" },
      label: "totals by id",
    };
    const wrapper = mountViewer({
      value: { id: 1, doc },
      editablePaths: ["doc"],
      filter: "total",
    });
    expect(JSON.parse((wrapper.vm as any).text)).toEqual({
      doc: { 1: { total: 5 }, 2: { total: 7 } },
    });
    expect(edit(wrapper, "doc", '"total": 5', '"total": 6')).toEqual({
      rowId: "1",
      rowPos: 1,
      key: "doc",
      value: { ...doc, 1: { total: 6, note: "first" } },
    });
  });

  it("doesn't confuse a hidden dotted key with a visible nested one", () => {
    const original = { "a.b": 1, a: { b: 2 } };
    expect(restoreFilteredProps({ a: { b: 3 } }, original, { a: { b: 2 } }))
      .toEqual({ "a.b": 1, a: { b: 3 } });
  });

  // JSON.parse and strings, because a `__proto__` literal sets the prototype
  it.each([
    {
      name: "hidden",
      edited: '{"total":6}',
      original: '{"__proto__":{"x":1},"total":5}',
      filtered: '{"total":5}',
      expected: '{"__proto__":{"x":1},"total":6}',
    },
    {
      name: "visible and edited",
      edited: '{"__proto__":{"total":6}}',
      original: '{"__proto__":{"total":5,"note":"first"},"b":2}',
      filtered: '{"__proto__":{"total":5}}',
      expected: '{"__proto__":{"total":6,"note":"first"},"b":2}',
    },
  ])("keeps a __proto__ key that is $name", ({ edited, original, filtered, expected }) => {
    const restored = restoreFilteredProps(
      JSON.parse(edited), JSON.parse(original), JSON.parse(filtered)
    );
    expect(JSON.stringify(restored)).toBe(expected);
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
    expect(vm.markers.filter((m: any) => m.from.ch !== m.to.ch)).toHaveLength(0);
    expect(vm.text).toContain(LONG);
  });

  it("collapses a long string again with Show less", () => {
    const wrapper = mountViewer({ value: { data: { bigtext: LONG } }, editablePaths: ["data"] });
    const vm = wrapper.vm as any;
    const click = () => vm.markers[0].decoration.spec.widget.toDOM().click();
    const [collapsed] = vm.markers;

    click();
    expect(vm.markers).toHaveLength(1);
    // Sits right after the value instead of covering it
    expect(vm.markers[0].from).toEqual(collapsed.to);
    expect(vm.markers[0].to).toEqual(collapsed.to);

    click();
    expect(vm.markers).toHaveLength(1);
    expect(vm.markers[0]).toMatchObject({ from: collapsed.from, to: collapsed.to });
  });

  it("collapses long strings again when switching between new rows", async () => {
    // New rows have no primary key, so only their position differs
    const wrapper = mountViewer({ dataId: "", dataPos: 1, value: { bigtext: LONG } });
    const vm = wrapper.vm as any;
    const [collapsed] = vm.markers;
    collapsed.decoration.spec.widget.toDOM().click();
    expect(vm.markers[0].from).toEqual(collapsed.to);

    await wrapper.setProps({ dataPos: 2 });
    expect(vm.markers).toHaveLength(1);
    expect(vm.markers[0]).toMatchObject({ from: collapsed.from, to: collapsed.to });
  });

  it("doesn't put Show less on another key when the expanded one is filtered out", async () => {
    const wrapper = mountViewer({
      value: { a: { keep: 1, big: LONG }, b: { big: "short" } },
    });
    const vm = wrapper.vm as any;
    vm.markers[0].decoration.spec.widget.toDOM().click();
    expect(vm.markers).toHaveLength(1);

    await wrapper.setProps({ filter: "/keep|b\\.big/" });
    expect(JSON.parse(vm.text)).toEqual({ a: { keep: 1 }, b: { big: "short" } });
    expect(vm.markers).toEqual([]);
  });

  it("doesn't recreate Show more markers when an edit is invalid", async () => {
    const wrapper = mountViewer({
      value: { data: { bigtext: LONG, n: 5 } },
      editablePaths: ["data"],
    });
    const vm = wrapper.vm as any;
    const [marker] = vm.markers;

    vm.handleEditableRangeChange(vm.editableRanges[0], '{ "n": }');
    vi.advanceTimersByTime(300);
    await vm.$nextTick();

    expect(vm.markers).toHaveLength(2);
    expect(vm.markers[0]).toBe(marker);
    expect(vm.markers[1].type).toBe("error");
  });

  describe("when something changes before the debounce fires", () => {
    const rowOne = { data: { hidden: "one", short: "abc" } };
    const rowTwo = { data: { hidden: "two", short: "def" } };

    /** Edit `short` in row one, apply the new props, then let the debounce fire. */
    async function editThenChange(filter: string, props: Record<string, unknown>) {
      const wrapper = mountViewer({ value: rowOne, editablePaths: ["data"], filter });
      const vm = wrapper.vm as any;
      const text = JSON.stringify(JSON.parse(vm.text).data).replace("abc", "xyz");
      vm.handleEditableRangeChange(vm.editableRanges[0], text);
      await wrapper.setProps(props);
      expect(wrapper.emitted("bks-json-value-change")).toBeUndefined();
      vi.advanceTimersByTime(300);
      return wrapper.emitted("bks-json-value-change");
    }

    const expected = [[{ rowId: "1", rowPos: 1, key: "data", value: { hidden: "one", short: "xyz" } }]];

    it.each(["", "short"])("emits the row that was edited (filter: '%s')", async (filter) => {
      expect(await editThenChange(filter, { dataId: "2", dataPos: 2, value: rowTwo })).toEqual(expected);
    });

    it.each([
      ["cleared", "short", ""],
      ["changed", "short", "hidden"],
      ["added", "", "short"],
    ])("keeps hidden keys when the filter is %s", async (_name, before, after) => {
      expect(await editThenChange(before, { filter: after })).toEqual(expected);
    });
  });

  describe("when several edits are made before the debounce fires", () => {
    const value = { a: { x: "foo" }, b: { x: "foo" } };

    function setup() {
      const wrapper = mountViewer({ value, editablePaths: ["a", "b"] });
      const vm = wrapper.vm as any;
      return {
        wrapper,
        vm,
        type: (id: string, text: string) =>
          vm.handleEditableRangeChange(vm.editableRanges.find((r: any) => r.id === id), text),
        /** Let the debounce fire and return only what it emitted. */
        flush() {
          const before = (wrapper.emitted("bks-json-value-change") ?? []).length;
          vi.advanceTimersByTime(300);
          return (wrapper.emitted("bks-json-value-change") ?? []).slice(before).map(([e]) => e);
        },
      };
    }

    const change = (key: string, x: string, row = 1) =>
      ({ rowId: String(row), rowPos: row, key, value: { x } });

    it("emits every column changed by Replace All", () => {
      const { vm, flush } = setup();
      const view = new EditorView({
        state: EditorState.create({
          doc: vm.text,
          extensions: vm.partialReadonly.extensions(vm.editableRanges),
        }),
      });
      view.dispatch({
        changes: [...vm.text.matchAll(/foo/g)].map((m: any) => ({
          from: m.index, to: m.index + 3, insert: "bar",
        })),
        userEvent: "input.replace.all",
      });
      expect(flush()).toEqual([change("a", "bar"), change("b", "bar")]);
      view.destroy();
    });

    it("emits edits to different rows with their own row", async () => {
      const { wrapper, type, flush } = setup();
      type("a", '{"x": "one"}');
      await wrapper.setProps({ dataId: "2", dataPos: 2 });
      type("a", '{"x": "two"}');
      expect(flush()).toEqual([change("a", "one", 1), change("a", "two", 2)]);
    });

    it("emits only the latest edit to a column", () => {
      const { type, flush } = setup();
      type("a", '{"x": "b"}');
      type("a", '{"x": "ba"}');
      type("a", '{"x": "bar"}');
      expect(flush()).toEqual([change("a", "bar")]);
    });

    it("doesn't emit an edit again after it has been emitted", async () => {
      const { wrapper, type, flush } = setup();
      type("a", '{"x": "one"}');
      expect(flush()).toEqual([change("a", "one")]);
      await wrapper.setProps({ dataId: "2", dataPos: 2 });
      type("b", '{"x": "two"}');
      expect(flush()).toEqual([change("b", "two", 2)]);
    });

    it("shows the error of an invalid column when another column is valid", () => {
      const { vm, type, flush } = setup();
      type("a", '{"x": }');
      type("b", '{"x": "bar"}');
      expect(flush()).toEqual([change("b", "bar")]);
      expect(vm.editableRangeErrors.map((e: any) => e.id)).toEqual(["a"]);
    });

    it("clears the error once the column is valid again", () => {
      const { vm, type, flush } = setup();
      type("a", '{"x": }');
      expect(flush()).toEqual([]);
      expect(vm.editableRangeErrors).toHaveLength(1);
      type("a", '{"x": "bar"}');
      expect(flush()).toEqual([change("a", "bar")]);
      expect(vm.editableRangeErrors).toEqual([]);
    });
  });
});
