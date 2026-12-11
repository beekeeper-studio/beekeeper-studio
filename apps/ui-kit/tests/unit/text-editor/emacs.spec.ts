import { TextEditor } from "../../../lib/components/text-editor/TextEditor";
import {
  getKillRing,
  resetKillRing,
} from "../../../lib/components/text-editor/extensions/emacs";

const editors: TextEditor[] = [];

function createEditor(initialValue: string, cursor = 0) {
  const editor = new TextEditor();
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  editor.initialize({ initialValue, keymap: "emacs", parent });
  editor.view.dispatch({ selection: { anchor: cursor } });
  editors.push(editor);
  return editor;
}

const KEY_CODES: Record<string, number> = {
  Delete: 46,
  "-": 189,
};

/** Press a key like `Ctrl-k` or `Alt-g`. Returns the keydown event. */
function press(editor: TextEditor, combo: string) {
  const parts = combo.split(/-(?!$)/);
  const key = parts.pop()!;
  const mods = new Set(parts);
  const keyCode =
    KEY_CODES[key] ?? (key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0);
  const event = new KeyboardEvent("keydown", {
    // Browsers report the shifted character, e.g. "F" for Shift-f.
    key: mods.has("Shift") && key.length === 1 ? key.toUpperCase() : key,
    code: /^[a-z]$/.test(key) ? `Key${key.toUpperCase()}` : key,
    keyCode,
    ctrlKey: mods.has("Ctrl"),
    altKey: mods.has("Alt"),
    shiftKey: mods.has("Shift"),
    bubbles: true,
    cancelable: true,
  });
  editor.view.contentDOM.dispatchEvent(event);
  return event;
}

function cursor(editor: TextEditor) {
  return editor.view.state.selection.main.head;
}

beforeEach(() => resetKillRing());

afterEach(() => {
  editors.splice(0).forEach((editor) => editor.destroy());
  document.body.innerHTML = "";
});

describe("emacs keymap", () => {
  describe("movement", () => {
    it("moves by character with Ctrl-F and Ctrl-B", () => {
      const editor = createEditor("select 1", 0);
      press(editor, "Ctrl-f");
      press(editor, "Ctrl-f");
      expect(cursor(editor)).toBe(2);
      press(editor, "Ctrl-b");
      expect(cursor(editor)).toBe(1);
    });

    it("extends the selection with Shift", () => {
      const editor = createEditor("select 1", 0);
      press(editor, "Ctrl-Shift-f");
      press(editor, "Ctrl-Shift-f");
      expect(editor.view.state.selection.main.from).toBe(0);
      expect(editor.view.state.selection.main.to).toBe(2);
    });

    it("moves by word with Alt-F and Alt-B", () => {
      const editor = createEditor("select foo from bar", 0);
      press(editor, "Alt-f");
      expect(cursor(editor)).toBe(6);
      press(editor, "Alt-f");
      expect(cursor(editor)).toBe(10);
      press(editor, "Alt-b");
      expect(cursor(editor)).toBe(7);
    });

    it("goes to the start and end of the line with Ctrl-A and Ctrl-E", () => {
      const editor = createEditor("select 1\nfrom foo", 12);
      press(editor, "Ctrl-a");
      expect(cursor(editor)).toBe(9);
      press(editor, "Ctrl-e");
      expect(cursor(editor)).toBe(17);
    });
  });

  describe("killing and yanking", () => {
    it("kills to the end of the line with Ctrl-K", () => {
      const editor = createEditor("select 1\nfrom foo", 6);
      press(editor, "Ctrl-k");
      expect(editor.getValue()).toBe("select\nfrom foo");
      expect(getKillRing()).toEqual([" 1"]);
    });

    it("kills the newline when only whitespace is left", () => {
      const editor = createEditor("select   \nfrom foo", 6);
      press(editor, "Ctrl-k");
      expect(editor.getValue()).toBe("selectfrom foo");
    });

    it("joins consecutive kills into one entry", () => {
      const editor = createEditor("a\nb\nc", 0);
      press(editor, "Ctrl-k");
      press(editor, "Ctrl-k");
      expect(editor.getValue()).toBe("b\nc");
      press(editor, "Ctrl-k");
      expect(editor.getValue()).toBe("\nc");
      expect(getKillRing()).toEqual(["a\nb"]);
    });

    it("starts a new entry once the cursor moves", () => {
      const editor = createEditor("ab\ncd", 0);
      press(editor, "Ctrl-k");
      press(editor, "Ctrl-f");
      press(editor, "Ctrl-k");
      expect(getKillRing()).toEqual(["ab", "cd"]);
    });

    it("yanks the last kill with Ctrl-Y, leaving the cursor after it", () => {
      const editor = createEditor("select 1", 6);
      press(editor, "Ctrl-k");
      press(editor, "Ctrl-a");
      press(editor, "Ctrl-y");
      expect(editor.getValue()).toBe(" 1select");
      expect(cursor(editor)).toBe(2);
      expect(editor.view.state.selection.main.empty).toBe(true);
    });

    it("swaps the yank for the previous kill with Alt-Y", () => {
      const editor = createEditor("one two", 0);
      press(editor, "Alt-d");
      press(editor, "Ctrl-f");
      press(editor, "Alt-d");
      expect(editor.getValue()).toBe(" ");
      press(editor, "Ctrl-y");
      expect(editor.getValue()).toBe(" two");
      press(editor, "Alt-y");
      expect(editor.getValue()).toBe(" one");
    });

    it("does nothing on Alt-Y when the last command was not a yank", () => {
      const editor = createEditor("one two", 0);
      press(editor, "Alt-d");
      press(editor, "Ctrl-y");
      press(editor, "Ctrl-e");
      editor.view.dispatch({ changes: { from: 0, insert: "x" } });
      press(editor, "Alt-y");
      expect(editor.getValue()).toBe("xone two");
    });

    it("kills a word with Alt-D", () => {
      const editor = createEditor("select foo", 0);
      press(editor, "Alt-d");
      expect(editor.getValue()).toBe(" foo");
      expect(getKillRing()).toEqual(["select"]);
    });

    it("deletes forward with Ctrl-D and Delete, without touching the kill ring", () => {
      const editor = createEditor("abc", 0);
      press(editor, "Ctrl-d");
      press(editor, "Delete");
      expect(editor.getValue()).toBe("c");
      expect(getKillRing()).toEqual([]);
    });
  });

  describe("numeric prefix", () => {
    it("repeats the next command", () => {
      const editor = createEditor("select 1", 0);
      press(editor, "Ctrl-3");
      press(editor, "Ctrl-f");
      expect(cursor(editor)).toBe(3);
    });

    it("applies to one command only", async () => {
      const editor = createEditor("select 1", 0);
      press(editor, "Ctrl-3");
      press(editor, "Ctrl-f");
      await Promise.resolve();
      press(editor, "Ctrl-f");
      expect(cursor(editor)).toBe(4);
    });

    it("reverses direction when negative", () => {
      const editor = createEditor("select 1", 5);
      press(editor, "Ctrl--");
      press(editor, "Ctrl-f");
      expect(cursor(editor)).toBe(4);
    });

    it("takes several digits", () => {
      const editor = createEditor("abcdefghijklmnop", 0);
      press(editor, "Ctrl-1");
      press(editor, "Ctrl-2");
      press(editor, "Ctrl-d");
      expect(editor.getValue()).toBe("mnop");
    });

    it("jumps to a line with Alt-G G", () => {
      const editor = createEditor("one\ntwo\nthree\nfour", 0);
      press(editor, "Ctrl-3");
      press(editor, "Alt-g");
      press(editor, "g");
      expect(cursor(editor)).toBe(8);
    });
  });

  it("keeps emacs keys from reaching the app's own shortcuts", () => {
    const editor = createEditor("select 1", 0);
    const appShortcut = vi.fn();
    editor.view.dom.parentElement!.addEventListener("keydown", appShortcut);
    const event = press(editor, "Ctrl-k");
    expect(event.defaultPrevented).toBe(true);
    expect(appShortcut).not.toHaveBeenCalled();
  });

  it("leaves keys it does not bind alone", () => {
    const editor = createEditor("select 1", 0);
    const appShortcut = vi.fn();
    editor.view.dom.parentElement!.addEventListener("keydown", appShortcut);
    press(editor, "Ctrl-Enter");
    expect(appShortcut).toHaveBeenCalled();
  });
});
