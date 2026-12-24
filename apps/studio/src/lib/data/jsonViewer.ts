import { TableKey } from "@/shared/lib/dialects/models";
import _ from "lodash";
import rawLog from "@bksLogger";
import { LineGutter } from "../editor/utils";
import { toRegexSafe } from "@/common/utils";
import { Decoration, WidgetType } from "@codemirror/view";

export interface UpdateOptions {
  dataId: number | string;
  dataPos: number;
  value: Record<string, unknown>;
  expandablePaths: string[];
  signs: Record<string, LineGutter["type"]>;
  editablePaths: string[];
}

const log = rawLog.scope("jsonViewer");


export interface ExpandablePath {
  path: string[];
  tableKey: TableKey;
}

/**
 * Find a line position of a key in a JSON string.
 *
 * We expect the string to be a result of `JSON.stringify(obj, null, 2)`
 **/
export function findKeyPosition(jsonStr: string, path: (string | number)[]) {
  const lines = jsonStr.split("\n");
  let lineSearchOffset = 0;

  for (let pathIdx = 0; pathIdx < path.length; pathIdx++) {
    const targetKey = path[pathIdx];
    let found = false;

    for (let i = lineSearchOffset; i < lines.length; i++) {
      // Escape regex metacharacters in the key: JSON keys commonly
      // contain '.', '+', '(' etc. (URLs, domains, dotted config
      // names), and an unescaped key would match the wrong line or
      // fail to match at all.
      const keyMatch = new RegExp(`^\\s{${(pathIdx + 1) * 2}}"${_.escapeRegExp(targetKey)}":`);

      if (keyMatch.test(lines[i])) {
        lineSearchOffset = i + 1;
        found = true;

        if (pathIdx === path.length - 1) {
          return i;
        }

        break;
      }
    }

    if (!found) {
      break;
    }
  }

  return -1;
}

function createExpandableElement(text: string) {
  const element = document.createElement("a");
  element.classList.add("expandable-value");
  element.innerText = text;

  const icon = document.createElement("i");
  icon.classList.add("material-icons");
  icon.innerText = "keyboard_arrow_down";

  element.appendChild(icon);

  return element;
}

// FIXME this works with string values only
function createTruncatableElement(text: string) {
  const element = document.createElement("a");
  element.classList.add("truncatable-value", "bks-tooltip-wrapper");
  element.innerText = text.slice(0, -1);

  const more = document.createElement("span");
  more.classList.add("more");
  more.innerText ="Show more";

  element.appendChild(more);
  element.appendChild(document.createTextNode('"'))

  return element;
}

export function findValueInfo(line: string) {
  const matches = line.match(/(^\s*".*":\s*)(.*?),?\s*$/);
  if (!matches) return null;

  const from = matches[1].length;
  const to = from + matches[2].length;
  const value = line.slice(from, to);

  return { from, to, value };
}

/** Remove all properties that don't contain the given filter */
export function deepFilterObjectProps(
  obj: Record<string, any>,
  filter: string
): Record<string, any> {
  const regex = toRegexSafe(filter);
  const lowerCaseFilter = filter.toLowerCase();
  const matches = (path: string) =>
    regex ? regex.test(path) : path.toLowerCase().includes(lowerCaseFilter);

  const filterProps = (current: Record<string, any>, parentPath: string) => {
    const entries: [string, any][] = [];
    for (const key of Object.keys(current)) {
      const path = parentPath ? `${parentPath}.${key}` : key;
      const value = current[key];

      if (_.isObject(value) && !_.isArray(value) && !binaryBufferOf(value)) {
        const filtered = filterProps(value, path);
        if (!_.isEmpty(filtered)) entries.push([key, filtered]);
      } else if (matches(path)) {
        entries.push([key, value]);
      }
    }
    return Object.fromEntries(entries);
  };

  return filterProps(obj, "");
}

export function restoreFilteredProps(
  edited: unknown,
  original: unknown,
  filtered: unknown
): unknown {
  if (!_.isPlainObject(edited) || !_.isPlainObject(original) || !_.isPlainObject(filtered)) {
    return edited;
  }

  const entries: [string, unknown][] = [];

  for (const key of Object.keys(original)) {
    if (_.has(edited, [key])) {
      entries.push([key, restoreFilteredProps(edited[key], original[key], filtered[key])]);
    } else if (!_.has(filtered, [key])) {
      entries.push([key, original[key]]);
    }
  }
  for (const key of Object.keys(edited)) {
    if (!_.has(original, [key])) entries.push([key, edited[key]]);
  }

  return Object.fromEntries(entries);
}

/**
 * Get all possible paths of an object excluding arrays.
 *
 * For example:
 * ```js
 * const obj = { a: { b: 0 }, c: [1, 2] }
 * console.log(getPaths(obj)) // ["a.b", "c"]
 * ```
 **/
export function getPaths(obj: Record<string, any>) {
  const keys = [];
  eachPath(obj, (path) => keys.push(path));
  return keys;
}

type Value = string | boolean | number | null;

/**
 * The buffer behind a binary value, or null if the value isn't binary.
 * Handles the mongodb objectid shape, where the buffer is nested one level.
 **/
export function binaryBufferOf(value: unknown): ArrayBufferView | null {
  if (_.isTypedArray(value)) {
    return value as ArrayBufferView;
  }
  // HACK: this is the case in mongodb objectid
  if (value && typeof value === "object" && _.isTypedArray((value as any).buffer)) {
    return (value as any).buffer;
  }
  return null;
}

/**
 * Recursively iterate through the object paths that has primitive values or
 * array
 *
 * Binary values are leaves, not objects to descend into. A typed array is
 * `isObject` and not `isArray`, so without this it would recurse once per byte
 * -- a megabyte blob produced a million path strings.
 **/
export function eachPath(
  obj: Record<string, any>,
  fn: (path: string, value: Value | Value[]) => void,
  currentPath = ''
) {
  const keys = Object.keys(obj);
  for (const key of keys) {
    const newPath = currentPath ? `${currentPath}.${key}` : key;
    const value = obj[key];

    if (_.isObject(value) && !_.isArray(value) && !binaryBufferOf(value)) {
      // Recurse if the value is an object
      eachPath(value, fn, newPath);
    } else {
      // Apply the callback function on the current path and value
      fn(newPath, value);
    }
  }
}

/** Mutate the row data to replace JSON columns with parsed JSON objects */
export function parseRowDataForJsonViewer(data: Record<string, any>, tableColumns: { field: string, dataType: string }[]) {
  tableColumns.forEach(column => {
    const columnValue = data[column.field]

    // Check if the column is a JSON column
    let isJsonColumn = String(column.dataType).toUpperCase() === 'JSON' || String(column.dataType).toUpperCase() === 'JSONB'

    // If the column is not a JSON column, check if it is a JSON string
    if (!isJsonColumn) {
      const isColumnHasStringAndNotEmpty = typeof columnValue === 'string' && columnValue.trim() !== ''

      if (isColumnHasStringAndNotEmpty) {
        const trimmedValue = columnValue.trim()
        const isJsonObjectString = trimmedValue.startsWith('{') && trimmedValue.endsWith('}')
        const isJsonArrayString = trimmedValue.startsWith('[') && trimmedValue.endsWith(']')

        if (isJsonObjectString || isJsonArrayString) {
          isJsonColumn = true
        }
      }
    }

    if (isJsonColumn) {
      try {
        if (_.isString(data[column.field])) {
          data[column.field] = JSON.parse(data[column.field])
        }
      } catch (e) {
        log.warn(`Failed to parse JSON for column ${column.field}:`, e)
      }
    }
  })
  return data
}

export function createTruncatableTextDecoration(
  text: string,
  onClick: () => void
): Decoration {
  return Decoration.replace({
    widget: new TruncatableTextWidget(text, onClick),
  });
}

class TruncatableTextWidget extends WidgetType {
  constructor(
    private readonly text: string,
    private readonly onClick: () => void
  ) {
    super();
  }

  toDOM(): HTMLElement {
    const element = createTruncatableElement(this.text);
    element.addEventListener("click", this.onClick);
    return element;
  }

  destroy(dom: HTMLElement) {
    dom.removeEventListener('click', this.onClick);
  }
}

export function createExpandableTextDecoration(
  text: string,
  onClick: () => void
): Decoration {
  return Decoration.replace({
    widget: new ExpandableTextWidget(text, onClick),
  });
}

class ExpandableTextWidget extends WidgetType {
  constructor(
    private readonly text: string,
    private readonly onClick: () => void
  ) {
    super();
  }

  toDOM(): HTMLElement {
    const element = createExpandableElement(this.text);
    element.addEventListener("click", this.onClick);
    return element;
  }

  destroy(dom: HTMLElement) {
    dom.removeEventListener('click', this.onClick);
  }
}

export function createShowLessTextDecoration(
  onClick: () => void
): Decoration {
  return Decoration.widget({
    widget: new ShowLessWidget(onClick),
    side: 1,
  });
}

class ShowLessWidget extends WidgetType {
  constructor(
    private readonly onClick: () => void
  ) {
    super();
  }

  toDOM(): HTMLElement {
    const element = document.createElement("a");
    element.classList.add("truncatable-value", "bks-tooltip-wrapper", "show-less-wrapper");

    const less = document.createElement("span");
    less.classList.add("more", "show-less");
    less.textContent = "Show less";

    element.appendChild(less);
    element.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.onClick();
    });
    return element;
  }

  destroy(dom: HTMLElement) {
    dom.removeEventListener('click', this.onClick);
  }
}
