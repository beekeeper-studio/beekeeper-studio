import {
  CellComponent,
  ColumnComponent,
  MenuObject,
  RangeComponent,
  Tabulator,
} from "tabulator-tables";
import { markdownTable } from "markdown-table";
import { ElectronPlugin } from "@/lib/NativeWrapper";
import Papa from "papaparse";
import { stringifyRangeData, rowHeaderField, isNumericDataType, isBksInternalColumn } from "@/common/utils";
import {
  freezeColumn,
  frozenDataColumns,
  isColumnFrozen,
  unfreezeAllColumns,
  unfreezeColumn,
} from "@/common/tabulator";
import { defaultEscapeString } from "@shared/lib/dialects/models";
import { escapeHtml } from "@shared/lib/tabulator";
import { uniqueColumnNames } from "@shared/lib/uniqueColumnNames";
import _ from "lodash";
// ?? not sure about this but :shrug:
import Vue from "vue";

type ColumnMenuItem = MenuObject<ColumnComponent>;
type RangeData = Record<string, any>[];
interface ExtractedData {
  /** Rows keyed by column title, made unique (num, num_2, ...) */
  data: RangeData;
  /** The real title behind each key of `data`, for header rows */
  titles: Record<string, string>;
  sources: RangeComponent[];
}

export const sortAscending: ColumnMenuItem = {
  label: createMenuItem("Sort ascending"),
  action: (_, column) => column.getTable().setSort(column.getField(), "asc"),
};

export const sortDescending: ColumnMenuItem = {
  label: createMenuItem("Sort descending"),
  action: (_, column) => column.getTable().setSort(column.getField(), "desc"),
};

export const hideColumn: ColumnMenuItem = {
  label: createMenuItem("Hide column"),
  action: (_, column) => column.hide(),
};

export const resizeAllColumnsToMatch: ColumnMenuItem = {
  label: createMenuItem("Resize all columns to match"),
  action: (_, column) => {
    try {
      column.getTable().blockRedraw();
      const columns = column.getTable().getColumns();
      columns.forEach((col) => {
        if (col.getField() !== rowHeaderField) {
          col.setWidth(column.getWidth());
        }
      });
    } catch (error) {
      console.error(error);
    } finally {
      column.getTable().restoreRedraw();
    }
  },
};

export const resizeAllColumnsToFitContent: ColumnMenuItem = {
  label: createMenuItem("Resize all columns to fit content"),
  action: (_, column) => resizeAllColumnsToFitContentAction(column.getTable()),
};

export const resizeAllColumnsToFixedWidth: ColumnMenuItem = {
  label: createMenuItem("Resize all columns to fixed width"),
  action: (_, column) => {
    try {
      column.getTable().blockRedraw();
      const columns = column.getTable().getColumns();
      columns.forEach((col) => {
        if (col.getField() !== rowHeaderField) {
          col.setWidth(200);
        }
      });
    } catch (error) {
      console.error(error);
    } finally {
      column.getTable().restoreRedraw();
    }
  },
};

export function resizeAllColumnsToFitContentAction(table: Tabulator) {
  try {
    const columns = table.getColumns();
    columns.forEach((col) => {
      if (col.getField() !== rowHeaderField) {
        col.setWidth(true);
      }
    });
  } catch (error) {
    console.error(error);
  } finally {
    table.restoreRedraw();
  }
}

export const commonColumnMenu = [
  sortAscending,
  sortDescending,
  { separator: true },
  resizeAllColumnsToMatch,
  resizeAllColumnsToFitContent,
  resizeAllColumnsToFixedWidth,
];

/** Menu items to freeze or unfreeze a data column and clear all frozen data columns. */
export function freezeColumnMenuItems(column: ColumnComponent): ColumnMenuItem[] {
  if (isBksInternalColumn(column.getField() ?? "")) {
    return [];
  }
  const frozen = isColumnFrozen(column);
  const table = column.getTable();
  const items: ColumnMenuItem[] = [
    {
      label: createMenuItem(frozen ? "Unfreeze column" : "Freeze column"),
      action: () => (frozen ? unfreezeColumn(column) : freezeColumn(column)),
    },
  ];
  if (frozenDataColumns(table).length > 0) {
    items.push({
      label: createMenuItem("Unfreeze all columns"),
      action: () => unfreezeAllColumns(table),
    });
  }
  return items;
}

export interface MenuItemOptions {
  /** Show the paid-feature star on the trailing edge. */
  ultimate?: boolean;
  /** Material icon name rendered on the leading edge, before the label. */
  icon?: string;
}

export function createMenuItem(
  label: string,
  shortcut: string | string[] = "",
  options: MenuItemOptions = {}
) {
  label = `<x-label>${escapeHtml(label)}</x-label>`;
  if (typeof shortcut !== "string") {
    shortcut = shortcut[0];
  }
  if (shortcut) shortcut = `<x-shortcut value="${escapeHtml(shortcut)}" />`;
  const leadingIcon = options.icon
    ? `<i class="material-icons leading-icon">${escapeHtml(options.icon)}</i>`
    : '';
  const ultimateIcon = options.ultimate ? `<i class="material-icons menu-icon">stars</i>` : '';
  return `<x-menuitem>${leadingIcon}${label}${shortcut}${ultimateIcon}</x-menuitem>`;
}

/** A non-interactive heading for a group of items. Pair it with `disabled: true`. */
export function createMenuSectionLabel(label: string) {
  return `<div class="BksContextMenu-section-label">${escapeHtml(label)}</div>`;
}

export async function buildCopyText(
  rangeData: RangeData,
  options: {
    type: "plain" | "tsv" | "json" | "markdown" | "sql" | "columnName" | "asIn";
    table?: string;
    schema?: string;
    escapeString?: (s: string, quote?: boolean) => string;
  },
  // Real column titles by key. Header rows show these, so columns that share
  // a title read the same as in every other copy and export (num | num).
  titles: Record<string, string> = {}
): Promise<string> {
  let text = "";
  const stringifiedRangeData = stringifyRangeData(rangeData);
  const headerOf = (key: string) => titles[key] ?? key;

  switch (options.type) {
    case "plain": {
      if (countCellsFromData(rangeData) === 1) {
        const key = Object.keys(stringifiedRangeData[0])[0];
        text = stringifiedRangeData[0][key];
      } else {
        text = Papa.unparse(stringifiedRangeData, {
          header: false,
          delimiter: "\t",
          quotes: false,
          escapeFormulae: false,
        });
      }
      break;
    }
    case "tsv":
      text = Papa.unparse(stringifiedRangeData, {
        header: false,
        delimiter: "\t",
        quotes: true,
        escapeFormulae: true,
      });
      break;
    case "json":
      text = JSON.stringify(rangeData);
      break;
    case "markdown": {
      const headers = Object.keys(stringifiedRangeData[0]).map(headerOf);
      text = markdownTable([
        headers,
        ...stringifiedRangeData.map((item) => Object.values(item)),
      ]);
      break;
    }
    case "asIn": {
      const [colDataType] = Object.keys(rangeData[0])
      const columns = await Vue.prototype.$util.send("conn/listTableColumns", {
        table: options.table,
        schema: options.schema
      });
      const dataType = columns.find(c => c.columnName === colDataType)?.dataType
      const isNumericType = dataType ? isNumericDataType(dataType) : false

      const escapeFn = options.escapeString || defaultEscapeString
      const textArr = rangeData.map(rd => {
        const [data] = Object.values(rd)
        return isNumericType ? data : `'${escapeFn(String(data))}'`
      })
      text = `(\n${textArr.join(',\n')}\n)`
      break
    }
    case "sql":
      text = await Vue.prototype.$util.send("conn/getInsertQuery", {
        tableInsert: {
          table: options.table,
          schema: options.schema,
          data: rangeData,
        },
      });
      break;
    case "columnName":
      text = Object.keys(rangeData[0]).map(headerOf).join(" ");
      break;
  }

  return text;
}

export function extractRanges(ranges: RangeComponent[]): ExtractedData {
  if (ranges.length === 0) return;

  if (ranges.length === 1) {
    const rangeData = ranges[0].getData() as RangeData;
    // Replace column identifiers with column titles
    const columns = ranges[0].getColumns();
    return {
      ...mapColumnIdsToTitles(rangeData, columns),
      sources: [ranges[0]],
    };
  }

  let sameColumns = true;
  let sameRows = true;
  const firstCols = ranges[0].getColumns();
  const firstRows = ranges[0].getRows();

  for (let i = 1; i < ranges.length; i++) {
    if (!_.isMatch(firstCols, ranges[i].getColumns())) {
      sameColumns = false;
    }

    if (!_.isMatch(firstRows, ranges[i].getRows())) {
      sameRows = false;
    }

    if (!sameColumns && !sameRows) break;
  }

  if (sameColumns) {
    const allData = ranges.reduce((data, range) => data.concat(range.getData()), []);
    // Replace column identifiers with column titles
    const columns = ranges[0].getColumns();
    return {
      ...mapColumnIdsToTitles(allData, columns),
      sources: ranges,
    };
  }

  if (sameRows) {
    const sorted = _.sortBy(ranges, (range) => range.getLeftEdge());
    const rows = sorted[0].getData() as RangeData;
    for (let i = 1; i < sorted.length; i++) {
      const data = sorted[i].getData() as RangeData;
      for (let j = 0; j < data.length; j++) {
        _.forEach(data[j], (value, key) => {
          rows[j][key] = value;
        });
      }
    }

    // Replace column identifiers with column titles
    const allColumns = sorted.reduce((cols, range) => cols.concat(range.getColumns()), []);
    const uniqueColumns = _.uniqBy(allColumns, col => col.getField());
    return {
      ...mapColumnIdsToTitles(rows, uniqueColumns),
      sources: ranges,
    };
  }

  const source = _.first(ranges);
  const rangeData = source.getData() as RangeData;

  // Replace column identifiers with column titles
  const columns = source.getColumns();
  return {
    ...mapColumnIdsToTitles(rangeData, columns),
    sources: [source],
  };
}

function countCellsFromData(data: RangeData) {
  return data.reduce((acc, row) => acc + Object.keys(row).length, 0);
}

/**
 * Read the clipboard and parse it as tab-separated rows. Returns `null` when
 * the clipboard is empty. On a parse error the raw text is returned as a single
 * cell so it can still be pasted into one row.
 */
export async function readClipboardRows(): Promise<string[][] | null> {
  const text = await ElectronPlugin.clipboard.readText();
  if (!text) return null;

  const parsed = Papa.parse(text, {
    header: false,
    delimiter: "\t",
  });

  if (parsed.errors.length > 0) {
    return [[text]];
  }

  return parsed.data as string[][];
}

// build tiled paste data to emulate sheets pasting behaviour
export function buildTiledPasteData(
  data: string[][],
  rangeRowCount: number,
  rangeColCount: number
): { pasteData: string[][]; rowCount: number; colCount: number } {
  const dataRowCount = data.length;
  const dataColCount = Math.max(...data.map((row) => row.length));

  const rowCount = dataRowCount * Math.max(1, Math.floor(rangeRowCount / dataRowCount));
  const colCount = dataColCount * Math.max(1, Math.floor(rangeColCount / dataColCount));

  const pasteData: string[][] = [];
  for (let r = 0; r < rowCount; r++) {
    const srcRow = data[r % dataRowCount];
    const row: string[] = [];
    for (let c = 0; c < colCount; c++) {
      row.push(srcRow[c % dataColCount]);
    }
    pasteData.push(row);
  }

  return { pasteData, rowCount, colCount };
}

export async function pasteRange(range: RangeComponent) {
  // Same parsing as "paste as new rows" — the two only differ in the
  // destination (overwrite existing cells here vs. insert new rows there).
  const data = await readClipboardRows();
  if (!data) return;

  if (data.length === 1 && data[0].length === 1) {
    // @ts-ignore
    range.fill(data[0][0]);
  } else {
    const table = range.getRows()[0].getTable();

    const rangeRowCount = range.getBottomEdge() - range.getTopEdge() + 1;
    const rangeColCount = range.getRightEdge() - range.getLeftEdge() + 1;

    const { pasteData, rowCount: targetRowCount, colCount: targetColCount } =
      buildTiledPasteData(data, rangeRowCount, rangeColCount);

    const rows = table
      .getRows("active")
      .slice(range.getTopEdge(), range.getTopEdge() + targetRowCount);
    const columns = table
      .getColumns(false)
      .filter((col) => col.isVisible())
      .slice(range.getLeftEdge(), range.getLeftEdge() + targetColCount);
    const lastRow = rows[rows.length - 1];
    range.setEndBound(lastRow.getCell(columns[columns.length - 1]));
    // @ts-ignore
    range.setData(pasteData);
  }
}

// Key each row by its columns' titles instead of their ids. Titles are made
// unique (num, num_2, ...) so columns that share one are all kept; `titles`
// maps each key back to the real title for header rows.
function mapColumnIdsToTitles(
  data: RangeData,
  columns: ColumnComponent[]
): { data: RangeData; titles: Record<string, string> } {
  if (!data || !data.length || !columns || !columns.length) return { data, titles: {} };

  const cols = columns.filter((col) => col.getField() !== rowHeaderField); // Skip row header
  const realTitles = cols.map((col) => col.getDefinition().title || col.getField());
  const keys = uniqueColumnNames(realTitles);
  const keyByField = new Map(cols.map((col, i) => [col.getField(), keys[i]]));
  const titles = Object.fromEntries(keys.map((key, i) => [key, realTitles[i]]));

  const mapped = data.map(row => {
    const newRow = {};
    Object.entries(row).forEach(([field, value]) => {
      newRow[keyByField.get(field) || field] = value;
    });
    return newRow;
  });
  return { data: mapped, titles };
}

export function copyActionsMenu(options: {
  tabulator: Tabulator;
  table?: string;
  schema?: string;
  escapeString?: (s: string, quote?: boolean) => string;
}) {
  const { tabulator, table, schema, escapeString } = options;
  const columnCount = tabulator.getRanges()[0].getColumns().length
  const copyActions = [
    {
      label: createMenuItem("Copy", "Control+C"),
      action: () => tabulator.copyRanges({ type: "plain" }),
    },
    {
      label: createMenuItem("Copy Column Name"),
      action: () => tabulator.copyRanges({ type: "columnName" }),
    },
    {
      label: createMenuItem("Copy as TSV for Excel"),
      action: () => tabulator.copyRanges({ type: "tsv" }),
    },
    {
      label: createMenuItem("Copy as JSON"),
      action: () => tabulator.copyRanges({ type: "json" }),
    },
    {
      label: createMenuItem("Copy as Markdown"),
      action: () => tabulator.copyRanges({ type: "markdown" }),
    },
    {
      label: createMenuItem("Copy as SQL"),
      action: () =>
        tabulator.copyRanges({
          type: "sql",
          table,
          schema,
        }),
    },
  ];

  if (columnCount === 1) {
    copyActions.push({
      label: createMenuItem("Copy for IN statement"),
      action: () => tabulator.copyRanges({ type: "asIn", table, schema, escapeString }),
    })
  }

  return copyActions
}

export function copyCellMenu(_e: any, cell: CellComponent) {
  const value = cell.getValue();
  const text = value == null ? "" : String(value);
  return [
    {
      label: createMenuItem("Copy"),
      action: async () => await ElectronPlugin.clipboard.writeText(text),
    },
  ];
}

export function pasteActionsMenu(
  range: RangeComponent,
  onPasteAsNewRows?: () => void
) {
  const actions = [
    {
      label: createMenuItem("Paste", window.bksConfig.getKeybindings("context-menu", "general.pasteSelection")),
      action: async () => await pasteRange(range),
    },
  ];
  if (onPasteAsNewRows) {
    actions.push({
      label: createMenuItem("Paste as new rows", window.bksConfig.getKeybindings("context-menu", "tableTable.pasteAsNewRows")),
      action: async () => onPasteAsNewRows(),
    });
  }
  return actions;
}
