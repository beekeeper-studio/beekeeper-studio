import { EditorSelection } from "@codemirror/state";
import { CompletionContext, CompletionSource, completionStatus } from "@codemirror/autocomplete";
import { SqlTextEditor } from "../../../lib/components/sql-text-editor/SqlTextEditor";
import { TextEditor } from "../../../lib/components/text-editor/TextEditor";
import { TextEditorConfiguration } from "../../../lib/components/text-editor/types";
import { setClipboard } from "../../../lib/utils";

function createEditor(config?: Partial<TextEditorConfiguration>) {
  const editor = new SqlTextEditor();
  const parent = document.createElement("div");
  editor.initialize({
    ...config,
    parent,
  });
  return editor;
}

function simulatePaste(editor: TextEditor, text: string) {
  const clipboardData = new DataTransfer();
  clipboardData.setData("text/plain", text);

  const event = new ClipboardEvent("paste", {
    clipboardData,
    bubbles: true,
    cancelable: true,
  });

  editor.view.contentDOM.dispatchEvent(event);
}

beforeAll(() => {
  setClipboard(
    new (class extends EventTarget implements Clipboard {
      async writeText(_text: string) {
        // do nothing
      }
      async readText() {
        return "";
      }
      async read(): Promise<ClipboardItem[]> {
        return [];
      }
      async write(_items: ClipboardItem[]) {
        // do nothing
      }
    })()
  );
});

describe("Regressions", () => {
  it("should allow pasting multi-line SQL queries using Ctrl+V in the query editor (Windows) - #3418", async () => {
    const editor = createEditor();
    const multilineSQLWithCarriageReturns = `SELECT * FROM users;\r\nWHERE active = true;\r\nORDER BY created_at DESC;`;
    const multiLineSQLWithoutCarriageReturns = `SELECT * FROM users;\nWHERE active = true;\nORDER BY created_at DESC;`;

    simulatePaste(editor, multilineSQLWithCarriageReturns);

    expect(editor.getValue()).toBe(multiLineSQLWithoutCarriageReturns);
  });

  it("should paste text on all cursor positions (multi-cursor paste)", async () => {
    const editor = createEditor({
      initialValue: `SELECT \nSELECT \nSELECT \n`,
    });

    editor.view.dispatch({
      selection: EditorSelection.create([
        EditorSelection.cursor(7), // End of line 1
        EditorSelection.cursor(15), // End of line 2
        EditorSelection.cursor(23), // End of line 3
      ]),
    });

    simulatePaste(editor, "id");

    expect(editor.getValue()).toBe(`SELECT id\nSELECT id\nSELECT id\n`);
  });
});

describe("Autocomplete trigger", () => {
  function typeSpace(editor: SqlTextEditor) {
    const pos = editor.getValue().length;
    editor.view.dispatch({
      changes: { from: pos, insert: " " },
      selection: EditorSelection.cursor(pos + 1),
    });
  }

  it.each(["SELECT * FROM", "SELECT * FROM users JOIN", "UPDATE", "SELECT 1;\nUPDATE"])(
    "opens completion after typing a space after %j",
    (initialValue) => {
      const editor = createEditor({ initialValue });
      typeSpace(editor);
      expect(completionStatus(editor.view.state)).not.toBeNull();
    }
  );

  it.each([
    "SELECT * FROM users FOR UPDATE",
    "INSERT INTO users (id) VALUES (1) ON CONFLICT (id) DO UPDATE",
    "INSERT INTO users (id) VALUES (1) ON DUPLICATE KEY UPDATE",
  ])("does not open completion after typing a space after %j", (initialValue) => {
    const editor = createEditor({ initialValue });
    typeSpace(editor);
    expect(completionStatus(editor.view.state)).toBeNull();
  });
});

describe("Autocomplete conventions configuration", () => {
  it("applies keywordCasing and quoteIdentifiers from the constructor config", async () => {
    // Covers the SqlTextEditor pass-through seam; the option behavior matrix
    // itself lives in conventions.spec.ts.
    const editor = new SqlTextEditor({
      keywordCasing: "upper",
      quoteIdentifiers: "always",
      schema: { MixedCase: ["Id"] },
    });
    const parent = document.createElement("div");
    editor.initialize({ parent, languageId: "text/x-mysql", initialValue: "select mix" });

    const pos = editor.getValue().length;
    const state = editor.view.state;
    const results = await Promise.all(
      state
        .languageDataAt<CompletionSource>("autocomplete", pos)
        .map((source) => source(new CompletionContext(state, pos, true)))
    );
    const options = results
      .filter(Boolean)
      .flatMap((result) => result.options)
      .map((o) => String(typeof o.apply === "string" ? o.apply : o.label));

    // quoteIdentifiers: "always" quotes MixedCase even though MySQL would
    // accept it bare.
    expect(options).toContain("`MixedCase`");
    // keywordCasing: "upper" upcases keywords despite the lowercase prefix.
    expect(options).toContain("SELECT");
    expect(options).not.toContain("select");
  });
});
