/**
 * A small, macOS-style set of emacs keybindings for CodeMirror 6.
 *
 * Ported from the CodeMirror 5 "emacsMini" keymap at
 * https://gist.github.com/rathboma/cc2276a4730262ff6acb45f8396bc318, itself a
 * trimmed down version of CodeMirror 5's emacs keymap (MIT licensed,
 * copyright Marijn Haverbeke and others).
 *
 * Only the movement, kill and yank keys are bound. Everything else falls
 * through to the default keymap, so copy, paste, undo and the app's own
 * shortcuts keep working.
 */
import {
  Command,
  EditorView,
  KeyBinding,
  keymap,
} from "@codemirror/view";
import {
  EditorSelection,
  Extension,
  Prec,
  SelectionRange,
  Text,
} from "@codemirror/state";
import {
  cursorCharBackward,
  cursorCharForward,
  cursorGroupBackward,
  cursorGroupForward,
  cursorLineDown,
  cursorLineEnd,
  cursorLineStart,
  cursorLineUp,
  deleteCharBackward,
  deleteCharForward,
  selectCharBackward,
  selectCharForward,
  selectGroupBackward,
  selectGroupForward,
  selectLineDown,
  selectLineEnd,
  selectLineStart,
  selectLineUp,
} from "@codemirror/commands";
import { findNext, findPrevious, gotoLine } from "@codemirror/search";
import { completionStatus, moveCompletionSelection } from "@codemirror/autocomplete";

// Kill ring. Shared between editors, like emacs' own.

const KILL_RING_SIZE = 50;
let killRing: string[] = [];

function addToRing(text: string) {
  killRing.push(text);
  if (killRing.length > KILL_RING_SIZE) killRing.shift();
}

function growRingTop(text: string) {
  if (!killRing.length) return addToRing(text);
  killRing[killRing.length - 1] += text;
}

function getFromRing(): string {
  return killRing[killRing.length - 1] || "";
}

function popFromRing(): string {
  if (killRing.length > 1) killRing.pop();
  return getFromRing();
}

/** Exposed for tests. */
export function getKillRing(): readonly string[] {
  return killRing;
}

/** Exposed for tests. */
export function resetKillRing() {
  killRing = [];
  lastKill = null;
  lastYank = null;
}

// Consecutive kills from the same spot append to the top of the ring, so
// pressing Ctrl-K repeatedly yanks back as one block.
let lastKill: { view: EditorView; pos: number; doc: Text } | null = null;

// Where the last yank went, so Alt-Y can swap it for an older kill.
let lastYank: { view: EditorView; length: number; doc: Text } | null = null;

type RingMode = "grow" | boolean;

/**
 * Kill (delete) one span per selection range. The main range's text goes to
 * the kill ring.
 */
function kill(
  view: EditorView,
  spans: { from: number; to: number }[],
  mainIndex: number,
  ring: RingMode
) {
  const { state } = view;
  const main = spans[mainIndex];
  const mainFrom = Math.min(main.from, main.to);
  const mainTo = Math.max(main.from, main.to);
  const text = state.doc.sliceString(mainFrom, mainTo);

  if (
    ring === "grow" &&
    lastKill &&
    lastKill.view === view &&
    lastKill.pos === state.selection.main.head &&
    lastKill.doc === state.doc
  ) {
    growRingTop(text);
  } else if (ring !== false) {
    addToRing(text);
  }

  view.dispatch({
    changes: spans.map(({ from, to }) => ({
      from: Math.min(from, to),
      to: Math.max(from, to),
    })),
    userEvent: "delete",
    scrollIntoView: true,
  });

  lastKill =
    ring === "grow"
      ? { view, pos: view.state.selection.main.head, doc: view.state.doc }
      : null;
}

// Numeric prefix (Ctrl-<digit>, Ctrl--) to repeat the next command. Crude,
// like the original.

const prefixes = new WeakMap<EditorView, string>();

function addPrefix(view: EditorView, digit: string) {
  const current = prefixes.get(view);
  if (current) {
    if (digit !== "-") prefixes.set(view, current + digit);
    return;
  }
  prefixes.set(view, digit);
}

function clearPrefix(view: EditorView) {
  prefixes.delete(view);
}

/**
 * Consume the pending prefix. Returns 1 when there is none, unless `precise`,
 * in which case it returns null.
 */
function getPrefix(view: EditorView, precise: true): number | null;
function getPrefix(view: EditorView, precise?: false): number;
function getPrefix(view: EditorView, precise = false): number | null {
  const digits = prefixes.get(view);
  if (!digits) return precise ? null : 1;
  clearPrefix(view);
  return digits === "-" ? -1 : Number(digits);
}

function isPrefixKey(event: KeyboardEvent) {
  return (
    event.ctrlKey &&
    !event.altKey &&
    !event.metaKey &&
    /^[0-9-]$/.test(event.key)
  );
}

const MODIFIER_KEYS = ["Shift", "Control", "Alt", "Meta", "CapsLock", "AltGraph"];

/**
 * The prefix applies to the next command only. Any key other than another
 * prefix key, a bare modifier, typed text (repeated by the input handler) or
 * the first half of `Alt-G G` drops it once that key has been handled.
 */
const prefixLifetime = Prec.highest(
  EditorView.domEventHandlers({
    keydown(event, view) {
      if (!prefixes.has(view)) return false;
      if (isPrefixKey(event)) return false;
      if (MODIFIER_KEYS.includes(event.key)) return false;
      const typed =
        event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey;
      if (typed) return false;
      if (event.altKey && event.code === "KeyG") return false;
      // Commands run synchronously during this keydown, so they still see
      // the prefix before it is cleared.
      queueMicrotask(() => clearPrefix(view));
      return false;
    },
  })
);

/** `Ctrl-3 x` types `xxx`. */
const repeatTypedText = EditorView.inputHandler.of((view, from, to, text) => {
  if (!prefixes.has(view)) return false;
  const count = getPrefix(view);
  if (count <= 1) return false;
  const insert = text.repeat(count);
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: from + insert.length },
    userEvent: "input.type",
    scrollIntoView: true,
  });
  return true;
});

/**
 * Run `forward` as many times as the prefix says, or `backward` when the
 * prefix is negative.
 */
function repeated(forward: Command, backward: Command = forward): Command {
  return (view) => {
    let count = getPrefix(view);
    const command = count < 0 ? backward : forward;
    count = Math.abs(count);
    for (let i = 0; i < count; i++) command(view);
    return true;
  };
}

// Commands

/** emacs `kill-line`: kill to the end of the line, or the newline if only whitespace is left. */
const killLine: Command = (view) => {
  const count = Math.max(1, getPrefix(view));
  for (let i = 0; i < count; i++) {
    const { state } = view;
    const spans = state.selection.ranges.map((range) => {
      const line = state.doc.lineAt(range.head);
      let to = line.to;
      if (!/\S/.test(state.doc.sliceString(range.head, line.to))) {
        to = Math.min(line.to + 1, state.doc.length);
      }
      return { from: range.head, to };
    });
    if (spans.every(({ from, to }) => from === to)) break;
    kill(view, spans, state.selection.mainIndex, "grow");
  }
  return true;
};

/** emacs `kill-word`. */
const killWord: Command = (view) => {
  let count = getPrefix(view);
  const forward = count > 0;
  count = Math.abs(count);
  const { state } = view;
  const spans = state.selection.ranges.map((range) => {
    let pos: SelectionRange = EditorSelection.cursor(range.head);
    for (let i = 0; i < count; i++) {
      const next = view.moveByGroup(pos, forward);
      if (next.head === pos.head) break;
      pos = next;
    }
    return { from: range.head, to: pos.head };
  });
  if (spans.every(({ from, to }) => from === to)) return true;
  kill(view, spans, state.selection.mainIndex, "grow");
  return true;
};

function insertYank(view: EditorView, text: string, replaceLength: number) {
  view.dispatch(
    view.state.changeByRange((range) => ({
      changes: { from: range.head - replaceLength, to: range.head, insert: text },
      range: EditorSelection.cursor(range.head - replaceLength + text.length),
    })),
    { userEvent: "input.paste", scrollIntoView: true }
  );
  lastYank = { view, length: text.length, doc: view.state.doc };
}

/** emacs `yank`: insert the most recent kill. */
const yank: Command = (view) => {
  getPrefix(view);
  const text = getFromRing();
  if (text) insertYank(view, text, 0);
  return true;
};

/** emacs `yank-pop`: replace what was just yanked with the previous kill. */
const yankPop: Command = (view) => {
  if (!lastYank || lastYank.view !== view || lastYank.doc !== view.state.doc) {
    return true;
  }
  insertYank(view, popFromRing(), lastYank.length);
  return true;
};

/** Deletes the selection if there is one, otherwise the next character. */
const deleteForwardChar: Command = repeated(deleteCharForward, deleteCharBackward);

/** With a prefix, jumps straight to that line; otherwise asks for one. */
const gotoLineEmacs: Command = (view) => {
  const line = getPrefix(view, true);
  if (line === null || line <= 0) return gotoLine(view);
  const target = view.state.doc.line(Math.min(line, view.state.doc.lines));
  view.dispatch({
    selection: { anchor: target.from },
    scrollIntoView: true,
  });
  return true;
};

/** Moves through the autocomplete list when it is open, otherwise by line. */
function lineMotion(move: Command, select: Command, down: boolean) {
  const moveLine = repeated(move, down ? cursorLineUp : cursorLineDown);
  const completion = moveCompletionSelection(down);
  return {
    run: (view: EditorView) =>
      completionStatus(view.state) === "active" ? completion(view) : moveLine(view),
    shift: repeated(select, down ? selectLineUp : selectLineDown),
  };
}

function binding(key: string, spec: Omit<KeyBinding, "key">): KeyBinding {
  // Keep the app's own shortcut for the same key (on Windows and Linux,
  // Ctrl-P is quick search) from firing as well.
  return { key, preventDefault: true, stopPropagation: true, ...spec };
}

function prefixBindings(): KeyBinding[] {
  return ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "-"].map((digit) =>
    binding(`Ctrl-${digit}`, {
      run: (view) => {
        addPrefix(view, digit);
        return true;
      },
    })
  );
}

export const emacsKeyBindings: readonly KeyBinding[] = [
  binding("Ctrl-k", { run: killLine }),
  binding("Ctrl-y", { run: yank }),
  binding("Alt-y", { run: yankPop }),
  binding("Ctrl-f", {
    run: repeated(cursorCharForward, cursorCharBackward),
    shift: repeated(selectCharForward, selectCharBackward),
  }),
  binding("Ctrl-b", {
    run: repeated(cursorCharBackward, cursorCharForward),
    shift: repeated(selectCharBackward, selectCharForward),
  }),
  binding("Ctrl-d", { run: deleteForwardChar }),
  binding("Delete", { run: deleteForwardChar }),
  binding("Alt-f", {
    run: repeated(cursorGroupForward, cursorGroupBackward),
    shift: repeated(selectGroupForward, selectGroupBackward),
  }),
  binding("Alt-b", {
    run: repeated(cursorGroupBackward, cursorGroupForward),
    shift: repeated(selectGroupBackward, selectGroupForward),
  }),
  binding("Alt-ArrowRight", {
    run: repeated(cursorGroupForward, cursorGroupBackward),
    shift: repeated(selectGroupForward, selectGroupBackward),
  }),
  binding("Alt-ArrowLeft", {
    run: repeated(cursorGroupBackward, cursorGroupForward),
    shift: repeated(selectGroupBackward, selectGroupForward),
  }),
  binding("Alt-d", { run: killWord }),
  binding("Ctrl-n", lineMotion(cursorLineDown, selectLineDown, true)),
  binding("Ctrl-p", lineMotion(cursorLineUp, selectLineUp, false)),
  binding("Ctrl-a", { run: cursorLineStart, shift: selectLineStart }),
  binding("Ctrl-e", { run: cursorLineEnd, shift: selectLineEnd }),
  // Also bound inside the search panel, so pressing them again moves to the
  // next match without leaving the search field.
  binding("Ctrl-s", { run: findNext, scope: "editor search-panel" }),
  binding("Ctrl-r", { run: findPrevious, scope: "editor search-panel" }),
  binding("Alt-g g", { run: gotoLineEmacs }),
  ...prefixBindings(),
];

export function emacs(): Extension {
  return [prefixLifetime, repeatTypedText, keymap.of(emacsKeyBindings)];
}
