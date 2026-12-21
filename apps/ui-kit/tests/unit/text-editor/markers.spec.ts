import { Decoration, WidgetType } from "@codemirror/view";
import { cursorCharLeft, cursorCharRight, deleteCharBackward } from "@codemirror/commands";
import { TextEditor } from "../../../lib/components/text-editor/TextEditor";

class CollapsedWidget extends WidgetType {
  toDOM() {
    const el = document.createElement("span");
    el.textContent = "…";
    return el;
  }
}

// A value collapsed the way the JSON viewer collapses a long string: the
// whole string is in the document, a widget stands in for it on screen.
const PREFIX = '"summary": ';
const HIDDEN = '"' + "x".repeat(100) + '"';

function createCollapsedEditor() {
  const editor = new TextEditor();
  editor.initialize({ parent: document.createElement("div"), initialValue: PREFIX + HIDDEN });
  editor.setMarkers([
    {
      type: "custom",
      from: { line: 0, ch: PREFIX.length },
      to: { line: 0, ch: PREFIX.length + HIDDEN.length },
      decoration: Decoration.replace({ widget: new CollapsedWidget() }),
    },
  ]);
  return editor;
}

describe("markers that replace text", () => {
  it("moves the cursor across the replaced text in one step", () => {
    const editor = createCollapsedEditor();
    const end = PREFIX.length + HIDDEN.length;

    editor.view.dispatch({ selection: { anchor: end } });
    cursorCharLeft(editor.view);
    expect(editor.view.state.selection.main.head).toBe(PREFIX.length);

    cursorCharRight(editor.view);
    expect(editor.view.state.selection.main.head).toBe(end);
  });

  it("doesn't delete single characters the user can't see", () => {
    const editor = createCollapsedEditor();
    const end = PREFIX.length + HIDDEN.length;

    // Step left from the end of the line, then delete, as a user would to
    // tidy up the end of a line.
    editor.view.dispatch({ selection: { anchor: end } });
    cursorCharLeft(editor.view);
    deleteCharBackward(editor.view);

    // The collapsed value is either all still there or all gone, which the
    // user can see. Losing part of it is the silent failure.
    const value = editor.getValue();
    expect(value.includes(HIDDEN) || !value.includes("x")).toBe(true);
  });
});
