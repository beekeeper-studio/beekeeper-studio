/**
 * Markers Extension for CodeMirror 6
 * 
 * Adds visual markers to text ranges in the editor. Supports error highlights,
 * text highlights, and custom widgets with click handlers.
 * 
 * Marker types:
 * - "error": Red underline with optional tooltip message
 * - "highlight": Background highlight
 * - "custom": Custom decoration or widget element
 * 
 * Usage:
 * 1. Add to extensions: markers({ markers: markerArray })
 * 2. Update markers: applyMarkers(view, newMarkers)
 */
import { EditorState, StateField, StateEffect, Extension, Range, Text } from "@codemirror/state";
import { EditorView, Decoration, DecorationSet, WidgetType } from "@codemirror/view";
import { EditorMarker } from "../types";

// Convert line/ch position to absolute position
function posFromLineCol(doc: Text, line: number, ch: number): number {
  if (line < 0 || line >= doc.lines) return 0;
  const lineStart = doc.line(line + 1).from; // Lines are 1-indexed in CodeMirror 6
  const lineEnd = doc.line(line + 1).to;
  return lineStart + Math.min(ch, lineEnd - lineStart);
}

// Widget for custom markers with elements
class MarkerWidget extends WidgetType {
  constructor(
    private element: HTMLElement,
    private onClick?: (event: MouseEvent) => void
  ) {
    super();
  }

  toDOM() {
    if (this.onClick) {
      this.element.addEventListener('click', this.onClick);
    }
    return this.element;
  }

  destroy() {
    if (this.onClick) {
      this.element.removeEventListener('click', this.onClick);
    }
  }

  eq(other: MarkerWidget) {
    return this.element === other.element;
  }
}

// State effect to update markers
export const setMarkersEffect = StateEffect.define<EditorMarker[]>();

// State field to store current markers
const markersField = StateField.define<EditorMarker[]>({
  create: () => [],
  update(markers, transaction) {
    for (let effect of transaction.effects) {
      if (effect.is(setMarkersEffect)) {
        return effect.value;
      }
    }
    return markers;
  },
});

function buildDecorations(
  doc: Text,
  markers: EditorMarker[],
  existing = new Map<Decoration, Range<Decoration>>()
): DecorationSet {
  const decorations: Range<Decoration>[] = [];

  for (const marker of markers) {
    try {
      if (marker.type === "custom" && marker.decoration && existing.has(marker.decoration)) {
        const range = existing.get(marker.decoration);
        if (range) decorations.push(range);
        continue;
      }

      const from = posFromLineCol(doc, marker.from.line, marker.from.ch);
      const to = posFromLineCol(doc, marker.to.line, marker.to.ch);

      if (marker.type === "error") {
        decorations.push(
          Decoration.mark({
            class: "cm-error",
            attributes: marker.message ? { title: marker.message } : undefined,
          }).range(from, to)
        );
      } else if (marker.type === "highlight") {
        decorations.push(
          Decoration.mark({
            class: "cm-highlight",
          }).range(from, to)
        );
      } else if (marker.type === "custom" && marker.decoration) {
        decorations.push(marker.decoration.range(from, to))
      } else if (marker.type === "custom" && marker.element) {
        decorations.push(
          Decoration.replace({
            widget: new MarkerWidget(marker.element, marker.onClick),
          }).range(from, to)
        );
      }
    } catch (e) {
      console.warn("Failed to create marker decoration:", e);
    }
  }

  return Decoration.set(decorations, true);
}

// State field to manage decorations
const markersDecorationField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(decorations, transaction) {
    // Map existing decorations through changes
    decorations = decorations.map(transaction.changes);

    for (let effect of transaction.effects) {
      if (effect.is(setMarkersEffect)) {
        const existing = new Map<Decoration, Range<Decoration>>();
        for (const marker of transaction.startState.field(markersField)) {
          if (marker.decoration) existing.set(marker.decoration, null);
        }
        decorations.between(0, transaction.newDoc.length, (from, to, value) => {
          if (existing.has(value)) existing.set(value, value.range(from, to));
        });
        return buildDecorations(transaction.newDoc, effect.value, existing);
      }
    }

    return decorations;
  },
  provide: f => EditorView.decorations.from(f),
});

const protectWidgets: Extension = [
  EditorView.atomicRanges.of((view) =>
    view.state.field(markersDecorationField).update({
      filter: (_from, _to, value) => !!value.spec.widget,
    })
  ),
  EditorState.changeFilter.of((tr) => {
    if (!tr.isUserEvent("input") && !tr.isUserEvent("delete")) return true;

    const locked: number[] = [];
    tr.startState
      .field(markersDecorationField)
      .between(0, tr.startState.doc.length, (from, to, value) => {
        if (value.spec.widget && tr.changes.touchesRange(from, to) !== "cover") {
          locked.push(from, to);
        }
      });
    return locked;
  }),
];

export function markers(config: { markers?: EditorMarker[] } = {}): Extension {
  const initialMarkers = config.markers ?? [];
  return [
    markersField.init(() => initialMarkers),
    markersDecorationField.init((state) => buildDecorations(state.doc, initialMarkers)),
    protectWidgets,
  ];
}

export function applyMarkers(view: EditorView, markers: EditorMarker[]) {
  view.dispatch({
    effects: setMarkersEffect.of(markers),
  });
}
