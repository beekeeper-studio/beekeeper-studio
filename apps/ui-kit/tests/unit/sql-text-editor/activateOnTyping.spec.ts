import { completionStatus, startCompletion } from "@codemirror/autocomplete";
import { SqlTextEditor } from "../../../lib/components/sql-text-editor/SqlTextEditor";
import { SQLExtensionsConfig } from "../../../lib/components/sql-text-editor/extensions";

function createEditor(value: string, config?: SQLExtensionsConfig) {
  const editor = new SqlTextEditor(config);
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  editor.initialize({ parent, initialValue: value });
  editor.view.dispatch({ selection: { anchor: value.length } });
  return editor;
}

function type(editor: SqlTextEditor, text: string) {
  const from = editor.view.state.selection.main.head;
  editor.view.dispatch({
    changes: { from, insert: text },
    selection: { anchor: from + text.length },
    userEvent: "input.type",
  });
}

// longer than CodeMirror's default activation delay
const settle = () => new Promise((resolve) => setTimeout(resolve, 250));

describe("activateOnTyping", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it.each([
    ["a word", "", "S"],
    ["a space after FROM", "SELECT * FROM", " "],
  ])("opens completions after typing %s by default", async (_, value, text) => {
    const editor = createEditor(value);

    type(editor, text);
    await settle();

    expect(completionStatus(editor.view.state)).not.toBeNull();
    editor.destroy();
  });

  it.each([
    ["a word", "", "S"],
    ["a space after FROM", "SELECT * FROM", " "],
  ])("stays closed after typing %s when turned off", async (_, value, text) => {
    const editor = createEditor(value, { activateOnTyping: false });

    type(editor, text);
    await settle();

    expect(completionStatus(editor.view.state)).toBeNull();
    editor.destroy();
  });

  it("still opens completions on request when turned off", async () => {
    const editor = createEditor("SEL", { activateOnTyping: false });

    startCompletion(editor.view);
    await settle();

    expect(completionStatus(editor.view.state)).toBe("active");
    editor.destroy();
  });
});
