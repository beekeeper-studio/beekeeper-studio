import { describe, it, expect, vi, afterEach } from "vitest";
import { ChangeSet, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { partialReadonly } from "@/lib/editor/extensions/partialReadOnly";

const DOC = `{
  "id": "foo",
  "a": ["foo", "foo", "foo"],
  "b": "foo"
}`;

describe("partialReadonly", () => {
  let view: EditorView;

  afterEach(() => view.destroy());

  /** `a` and `b` are editable, `id` isn't. */
  function setup() {
    const partial = partialReadonly();
    const range = (id: string, line: number, value: string) => {
      const ch = DOC.split("\n")[line].indexOf(value);
      return { id, from: { line, ch }, to: { line, ch: ch + value.length } };
    };
    view = new EditorView({
      state: EditorState.create({
        doc: DOC,
        extensions: [
          partial.extensions([
            range("a", 2, '["foo", "foo", "foo"]'),
            range("b", 3, '"foo"'),
          ]),
        ],
      }),
    });

    const listener = vi.fn();
    partial.addListener("change", (range, value) => listener(range.id, value));

    return {
      /** Replace matches after the read-only `id`, in one transaction. */
      replace(search: RegExp, insert: string) {
        const start = view.state.doc.line(3).from;
        const changes = [...view.state.doc.toString().matchAll(search)]
          .filter((match) => match.index! >= start)
          .map((match) => ({ from: match.index!, to: match.index! + match[0].length, insert }));
        const before = view.state;
        view.dispatch({ changes, userEvent: "input.replace.all" });
        const redo = ChangeSet.of(changes, before.doc.length);
        return { undo: redo.invert(before.doc), redo };
      },
      /** Dispatched like CodeMirror's history does, which skips the filters. */
      applyHistory(changes: ChangeSet, userEvent: "undo" | "redo") {
        view.dispatch({ changes, userEvent, filter: false });
      },
      /** What was reported since the last call. */
      reported() {
        const calls = [...listener.mock.calls];
        listener.mockClear();
        return calls;
      },
    };
  }

  it.each([
    ["longer", "longer"],
    ["shorter", "x"],
    ["empty", ""],
  ])("reports each range once when several matches are replaced by %s text", (_name, word) => {
    const { replace, reported } = setup();
    replace(/foo/g, word);
    expect(reported()).toEqual([
      ["a", `["${word}", "${word}", "${word}"]`],
      ["b", `"${word}"`],
    ]);
  });

  it("reports the restored value on undo and redo", () => {
    const { replace, applyHistory, reported } = setup();
    const { undo, redo } = replace(/foo/g, "longer");
    reported();

    applyHistory(undo, "undo");
    expect(view.state.doc.toString()).toBe(DOC);
    expect(reported()).toEqual([["a", '["foo", "foo", "foo"]'], ["b", '"foo"']]);

    applyHistory(redo, "redo");
    expect(reported()).toEqual([["a", '["longer", "longer", "longer"]'], ["b", '"longer"']]);
  });

  it("keeps the whole value editable after an undo", () => {
    const { replace, applyHistory, reported } = setup();
    applyHistory(replace(/foo/g, "x").undo, "undo");
    reported();

    replace(/"foo"$/gm, '"end"');
    expect(reported()).toEqual([["b", '"end"']]);
  });

  it("blocks and doesn't report edits outside of the editable ranges", () => {
    const { reported } = setup();
    const from = DOC.indexOf("foo");
    view.dispatch({ changes: { from, to: from + 3, insert: "bar" }, userEvent: "input.type" });
    expect(view.state.doc.toString()).toBe(DOC);
    expect(reported()).toEqual([]);
  });

  it("doesn't report changes that aren't made by the user", () => {
    const { reported } = setup();
    view.dispatch({ changes: { from: 0, to: DOC.length, insert: DOC.replaceAll("foo", "bar") } });
    expect(view.state.doc.toString()).toContain("bar");
    expect(reported()).toEqual([]);
  });
});
