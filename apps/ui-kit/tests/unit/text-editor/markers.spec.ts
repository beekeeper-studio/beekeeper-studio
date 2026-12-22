import { history, undo, cursorCharLeft, deleteCharBackward, deleteCharForward, deleteGroupBackward } from "@codemirror/commands";
import { EditorState } from "@codemirror/state";
import { Decoration, EditorView, WidgetType } from "@codemirror/view";
import { markers, applyMarkers } from "../../../lib/components/text-editor/extensions/markers";
import { EditorMarker } from "../../../lib/components/text-editor/types";

class TestWidget extends WidgetType {
  toDOM() {
    const element = document.createElement("a");
    element.className = "test-widget";
    return element;
  }
}

const LONG = `"${"0123456789".repeat(3)}"`;
const DOC = `{\n  "big": ${LONG},\n  "n": 5\n}`;
const FROM = DOC.indexOf(LONG);
const TO = FROM + LONG.length;
const PROPERTY = `"big": ${LONG},`;
const PROPERTY_FROM = DOC.indexOf(PROPERTY);
const CH = FROM - DOC.indexOf("\n") - 1;

function widgetMarker(): EditorMarker {
  return {
    type: "custom",
    from: { line: 1, ch: CH },
    to: { line: 1, ch: CH + LONG.length },
    decoration: Decoration.replace({ widget: new TestWidget() }),
  } as EditorMarker;
}

const errorMarker = {
  type: "error",
  from: { line: 2, ch: 2 },
  to: { line: 2, ch: 8 },
  message: "bad",
} as EditorMarker;

describe("markers", () => {
  let view: EditorView;
  /** Called for every edit that gets past the change filters */
  let onEdit: ReturnType<typeof vi.fn>;

  function mount(initial: EditorMarker[], head: number, anchor = head) {
    onEdit = vi.fn();
    view = new EditorView({
      parent: document.body,
      state: EditorState.create({
        doc: DOC,
        selection: { anchor, head },
        extensions: [
          markers({ markers: initial }),
          history(),
          EditorState.transactionFilter.of((tr) => {
            if (tr.docChanged) onEdit();
            return tr;
          }),
        ],
      }),
    });
  }

  const text = () => view.state.doc.toString();
  const widgets = () => view.dom.querySelectorAll(".test-widget").length;
  const type = (insert: string) => view.dispatch({
    ...view.state.replaceSelection(insert),
    userEvent: "input.type",
  });

  afterEach(() => view.destroy());

  it.each([
    ["backspace on the right", TO, deleteCharBackward],
    ["delete on the left", FROM, deleteCharForward],
    ["ctrl+backspace on the right", TO, deleteGroupBackward],
  ])("doesn't change text behind a widget with %s", (_name, pos, command) => {
    mount([widgetMarker()], pos);
    command(view);
    expect(text()).toBe(DOC);
    expect(onEdit).not.toHaveBeenCalled();
  });

  it("moves the cursor over a widget in one step", () => {
    mount([widgetMarker()], TO);
    cursorCharLeft(view);
    expect(view.state.selection.main.head).toBe(FROM);
  });

  it("doesn't change text behind a widget when only that text is selected", () => {
    mount([widgetMarker()], TO, FROM);
    deleteCharBackward(view);
    expect(text()).toBe(DOC);
    view.dispatch({ selection: { anchor: FROM, head: TO } });
    type("X");
    expect(text()).toBe(DOC);
  });

  it("deletes text behind a widget along with the text around it", () => {
    mount([widgetMarker()], TO + 1, PROPERTY_FROM);
    deleteCharBackward(view);
    expect(text()).toBe(DOC.replace(PROPERTY, ""));
    undo(view);
    expect(text()).toBe(DOC);
  });

  it("replaces only visible matches", () => {
    mount([widgetMarker()], 0);
    view.dispatch({
      changes: [...DOC.matchAll(/5/g)].map((m) => ({ from: m.index, to: m.index + 1, insert: "9" })),
      userEvent: "input.replace.all",
    });
    expect(text()).toBe(DOC.replace('"n": 5', '"n": 9'));
  });

  it("doesn't block programmatic changes", () => {
    mount([widgetMarker()], 0);
    view.dispatch({ changes: { from: FROM + 1, to: FROM + 2 } });
    expect(text()).toHaveLength(DOC.length - 1);
  });

  it("doesn't block edits in error markers", () => {
    mount([errorMarker], DOC.lastIndexOf("5") + 1);
    deleteCharBackward(view);
    expect(text()).toBe(DOC.replace('"n": 5', '"n": '));
  });

  it("allows editing once the widget is removed", () => {
    mount([widgetMarker()], TO);
    expect(widgets()).toBe(1);
    applyMarkers(view, []);
    expect(widgets()).toBe(0);
    deleteCharBackward(view);
    expect(text()).toBe(DOC.slice(0, TO - 1) + DOC.slice(TO));
  });

  it("doesn't cover new text when the same marker is applied again", () => {
    const marker = widgetMarker();
    mount([marker], TO + 1, PROPERTY_FROM);
    type('"ab');
    applyMarkers(view, [marker, errorMarker]);
    expect(widgets()).toBe(0);
    deleteCharBackward(view);
    expect(text()).toBe(DOC.replace(PROPERTY, '"a'));
  });

  it("keeps a widget on its text when the same marker is applied again", () => {
    const marker = widgetMarker();
    mount([marker], 1);
    type("\n\n");
    applyMarkers(view, [marker, errorMarker]);
    expect(widgets()).toBe(1);
    view.dispatch({ selection: { anchor: TO + 2 } });
    deleteCharBackward(view);
    expect(text()).toBe(DOC.replace("{", "{\n\n"));
  });
});
