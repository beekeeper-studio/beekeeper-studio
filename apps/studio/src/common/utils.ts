// Copyright (c) 2015 The SQLECTRON Team

import { Error as CustomError } from '../lib/errors'
import _ from 'lodash';
import { format, formatDialect, FormatOptionsWithDialect, FormatOptionsWithLanguage } from 'sql-formatter';
import { TableFilter, TableOrView, Routine, TableColumn } from '@/lib/db/models';
import { SettingsPlugin } from '@/plugins/SettingsPlugin';
import { IndexColumn } from '@shared/lib/dialects/models';
import type { Stream } from 'stream';

export function camelCaseObjectKeys(data) {
  if (_.isArray(data)) return data.map(camelCaseObjectKeys);
  if (_.isPlainObject(data)) {
    return _.deepMapKeys(data, (_value, key) => _.camelCase(key))
  }
  return data
}

export function snakeCaseObjectKeys(data) {
  if (_.isArray(data)) return data.map(snakeCaseObjectKeys);
  if (_.isPlainObject(data)) {
    return _.mapValues(
      _.mapKeys(data, (_v, k) => _.snakeCase(k)),
      snakeCaseObjectKeys
    )
  }
  return data
}

export function parseIndexColumn(str: string): IndexColumn {
  str = str.trim()

  const order = str.endsWith(' DESC') ? 'DESC' : 'ASC'
  const nameAndPrefix = str.replaceAll(' DESC', '').trimEnd()

  let name: string = nameAndPrefix
  let prefix: number | null = null

  const prefixMatch = nameAndPrefix.match(/\((\d+)\)$/)
  if (prefixMatch) {
    prefix = Number(prefixMatch[1])
    name = nameAndPrefix.slice(0, nameAndPrefix.length - prefixMatch[0].length).trimEnd()
  }

  return { name, order, prefix }
}

export function having<T, U>(item: T | undefined | null, f: (T) => U, errorOnNone?: string): U | null {
  if (item) return f(item)
  if (errorOnNone) throw new Error(errorOnNone)
  return null
}

export function readWebFile(file: File) {
  const reader = new FileReader()
  const result = new Promise<string>((resolve, reject) => {
    reader.onload = () => {
      resolve(reader.result as string)
    }
    reader.onerror = () => {
      reject(reader.error)
    }
    reader.onabort = () => {
      reject(new Error('File reading aborted'))
    }
  })
  reader.readAsText(file)
  return {
    result,
    abort: reader.abort,
  }
}

export async function waitPromise(time: number) {
  return new Promise((resolve) => setTimeout(resolve, time));
}


export function createCancelablePromise(error: CustomError, timeIdle = 100): any {
  let canceled = false;
  let discarded = false;


  return {
    async wait() {
      while (!canceled && !discarded) {
        await waitPromise(timeIdle);
      }

      if (canceled) {
        const err = new Error(error.message || 'Promise canceled.');

        Object.getOwnPropertyNames(error)
          .forEach((key: string) => err[key] = error[key]); // eslint-disable-line no-return-assign

        throw err;
      }
    },
    cancel() {
      canceled = true;
    },
    discard() {
      discarded = true;
    },
    get canceled() {
      return canceled;
    }
  };
}

export function makeString(value: any): string {
  if(value === BigInt(0)) return '0';
  return _.toString(value);
}

// Format SQL / SQL-like text using sql-formatter. Accepts both the classic
// `{ language }` shape (built-in dialects like postgresql, mysql, trino) and
// the v15 `{ dialect }` shape for custom dialect definitions (PartiQL). Falls
// back to the raw input if the formatter can't parse — callers rely on this
// never throwing.
export function safeSqlFormat(
  query: string,
  options?: FormatOptionsWithLanguage | FormatOptionsWithDialect
): string {
  try {
    if (options && 'dialect' in options && options.dialect) {
      return formatDialect(query, options as FormatOptionsWithDialect);
    }
    return format(query, options as FormatOptionsWithLanguage);
  } catch (_ex) {
    return query;
  }
}

/** Join filters by AND or OR */
export function joinFilters(filters: string[], ops: TableFilter[] = []): string {
  if (filters.length === 0) return ''
  return filters.reduce((a, b, idx) => `${a} ${ops[idx]?.op || 'AND'} ${b}`)
}

/** Filter types whose value is a list of values, eg `in` and `not in` */
export function isListFilter(type: string): boolean {
  return type === 'in' || type === 'not in'
}

/** Get rid of invalid filters and parse if needed */
export function normalizeFilters(filters: TableFilter[]) {
  const normalized: TableFilter[] = [];
  for (const filter of filters as TableFilter[]) {
    if (!(filter.type && filter.field && (filter.value || filter.type.includes('is')))) continue;
    if (isListFilter(filter.type)) {
      // Quick Filter sets the value to an array of the selected cell values
      const value = _.isArray(filter.value)
        ? filter.value
        : splitListFilterValue(filter.value.toString());
      normalized.push({ ...filter, value });
      // Leave the caller's value alone: joining an array would split values
      // that contain commas the next time it is normalized
      continue;
    } else {
      normalized.push(filter);

      if (filter.type.includes('is')) {
        continue;
      }
    }
    filter.value = filter.value.toString();
  }
  return normalized;
}

/**
 * Splits the text of an `in` / `not in` filter into its values. Besides the
 * plain `foo, bar` form it reads the SQL list that "Copy for IN statement"
 * produces, eg `(1, 2)` or `('a', 'it''s')`, one value per line: the wrapping
 * parentheses and the quotes around each value are removed.
 */
function splitListFilterValue(text: string): string[] {
  const list = unwrapSqlList(text.trim())
  if (list === null) return text.split(/\s*,\s*/)
  return splitOutsideQuotes(list).map((value) => unquoteSqlString(value.trim()))
}

// The text inside a parenthesized list, or null when the parentheses do not
// wrap the whole text, eg `(555) 123-4567, (555) 987-6543`. A single value is
// only unwrapped when it is a number or a quoted string, so `( 4182 )` copied
// from one cell is read and `(none)` is kept as it is.
function unwrapSqlList(text: string): string | null {
  if (!text.startsWith('(') || !text.endsWith(')')) return null
  let depth = 0
  let inQuotes = false
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (char === "'") inQuotes = !inQuotes
    if (inQuotes) continue
    if (char === '(') depth++
    if (char === ')') depth--
    if (depth === 0 && i < text.length - 1) return null
  }
  if (depth !== 0) return null
  const inner = text.slice(1, -1)
  return /[,\n]/.test(inner) || isSqlLiteral(inner.trim()) ? inner : null
}

function isSqlLiteral(value: string): boolean {
  return /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(value) || /^'[\s\S]*'$/.test(value)
}

function splitOutsideQuotes(list: string): string[] {
  const values = ['']
  let inQuotes = false
  for (const char of list) {
    if (char === "'") inQuotes = !inQuotes
    if (char === ',' && !inQuotes) values.push('')
    else values[values.length - 1] += char
  }
  return values
}

function unquoteSqlString(value: string): string {
  const quoted = value.length >= 2 && value.startsWith("'") && value.endsWith("'")
  return quoted ? value.slice(1, -1).replaceAll("''", "'") : value
}

/** Create an object for filter used in Row Filter Builder */
export function createTableFilter(field: string): TableFilter {
  return { op: "AND", field, type: "=", value: "" }
}

// isEmpty(1) returns true, we don't want that!
// https://stackoverflow.com/questions/36691125/lodash-isblank
export function isBlank(value) {
  return _.isEmpty(value) && !_.isNumber(value) || _.isNaN(value);
}

/** Check if an array of filters is considered empty */
export function checkEmptyFilters(filters: TableFilter[]): boolean {
  if (filters.length === 0) {
    return true
  }
  if (filters.length === 1) {
    return isBlank(filters[0].value)
  }
  return filters.every(filter => isBlank(filter.value));
}

/** Useful for identifying an entity item in table list */
export function entityId(schema: string, entity?: TableOrView | Routine) {
  if (entity) return `${entity.entityType}.${schema}.${entity.name}`;
  return `schema.${schema}`;
}

/** Determines if a table in the sidebar corresponds to the currently active tab */
export function isTableActiveInTab(
  table: { name?: string; schema?: string | null } | null | undefined,
  activeTab: any
): boolean {
  if (!table?.name || !activeTab) return false;
  if (!['table', 'table-properties'].includes(activeTab.tabType)) return false;

  const activeName = activeTab.tableName || activeTab.table?.name;
  const activeSchema = activeTab.schemaName ?? activeTab.table?.schema ?? null;
  const thisSchema = table.schema ?? null;

  return activeName === table.name && activeSchema === thisSchema;
}

export function isFile(e: DragEvent) {
    const dt = e.dataTransfer;
    for (let i = 0; i < dt.types.length; i++) {
        if (dt.types[i] === "Files") {
            return true;
        }
    }
    return false;
}

export async function setLastExportPath(exportPath: string) {
  await SettingsPlugin.set('lastExportPath', exportPath)
}

// Stringify all the arrays and objects in range data
export function stringifyRangeData(rangeData: Record<string, any>[]) {
  const transformedRangeData:Record<string, any>[]  = [];

  for (let i = 0; i < rangeData.length; i++) {
    const keys = Object.keys(rangeData[i]);

    transformedRangeData[i] = {};

    for (const key of keys) {
      let value = rangeData[i][key];

      if (_.isTypedArray(value)) {
        value = typedArrayToString(value);
      } else if (value && typeof value === "object") {
        value = JSON.stringify(value);
      }

      transformedRangeData[i][key] = value
    }
  }

  return transformedRangeData;
}

export const rowHeaderField = '--row-header--bks';

export function isBksInternalColumn(field: string) {
  return field.endsWith('--bks')
    || field.startsWith('__beekeeper_internal')
    || field === rowHeaderField;
}

export function streamToString(stream: Stream): Promise<string> {
  const chunks = [];
  return new Promise((resolve, reject) => {
    stream.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    stream.on("error", (err) => reject(err));
    stream.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
  });
}

export function streamToBuffer(stream: Stream): Promise<Buffer> {
  const chunks = [];
  return new Promise((resolve, reject) => {
    stream.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    stream.on("error", (err) => reject(err));
    stream.on("end", () => resolve(Buffer.concat(chunks)));
  });
}

/** Make `object.toString` look better :D */
export function friendlyJsonObject<T extends object>(obj: T): T {
  Object.defineProperties(obj, {
    [Symbol.toPrimitive]() {
      try {
        return stringifyWithBigInt(obj);
      } catch (ex) {
        console.warn('Error serializing object:', obj, ex);
        return "[object Object]"
      }
    },
  });

  if(!Object.prototype.hasOwnProperty.call(obj, "toString")){
    Object.defineProperties(obj, {
      toString: {
        value() {
          try {
            return stringifyWithBigInt(obj);
          } catch (ex) {
            console.warn('Error serializing object:', obj, ex);
            return "[object Object]"
          }
        },
        enumerable: false, // This tells js to not clone this property. Useful when we want to send this object to utility.
        }
      })
   }

  return obj;
}

export function stringifyWithBigInt(value: any): string {
  return JSON.stringify(
    value,
    (_key, val) => typeof val === 'bigint' ? `${val}n` : val
  );
}

/**
 * Convert Typed Array (Array Buffer View) to string based on `binaryEncoding`.
 * When maxChars is provided, only enough leading bytes to produce ~maxChars
 * characters get converted, avoiding large string allocations for big buffers.
 */
export function typedArrayToString(typedArray: ArrayBufferView, forceEncoding?: 'hex' | 'base64', maxChars?: number) {
  const encoding = forceEncoding || window.bksConfig.ui.general.binaryEncoding

  if (maxChars !== undefined && typedArray.byteLength > 0) {
    const maxBytes = encoding === 'base64'
      ? Math.floor(maxChars / 4) * 3
      : Math.ceil(maxChars / 2)
    if (typedArray.byteLength > maxBytes) {
      const bytes = typedArray instanceof Uint8Array
        ? typedArray.subarray(0, maxBytes)
        : new Uint8Array(typedArray.buffer, typedArray.byteOffset, maxBytes)
      // @ts-expect-error polyfill
      return encoding === 'base64' ? bytes.toBase64() : bytes.toHex()
    }
  }

  // @ts-expect-error polyfill
  return encoding === 'base64' ? typedArray.toBase64() : typedArray.toHex();
}

/**
 * Number of characters `typedArrayToString` would produce for a buffer of
 * `byteLength` bytes, without doing the conversion. Lets callers decide
 * whether a buffer needs truncating before paying to encode it.
 */
export function encodedStringLength(byteLength: number, forceEncoding?: 'hex' | 'base64') {
  const encoding = forceEncoding || window.bksConfig.ui.general.binaryEncoding
  return encoding === 'base64' ? Math.ceil(byteLength / 3) * 4 : byteLength * 2
}

export function stringToTypedArray(str: string, forceEncoding?: 'hex' | 'base64') {
  const encoding = forceEncoding || window.bksConfig.ui.general.binaryEncoding
  if (encoding === 'base64') {
    // @ts-expect-error polyfill
    return Uint8Array.fromBase64(str);
  } else {
    // @ts-expect-error polyfill
    return Uint8Array.fromHex(str);
  }
}

export function removeUnsortableColumnsFromSortBy(sortParms: { field: string; dir: string }[], tableColumns: TableColumn[], disallowedSortColumns = []) {
  return sortParms.reduce((acc, sortObj) => {
      const found = tableColumns.find(el => el.columnName.toLowerCase() === sortObj.field.toLowerCase())

      if (!found) return acc
      if (disallowedSortColumns.includes(found.dataType.toLowerCase())) return acc

      acc.push(sortObj)
      return acc
    }, [])
}

export function toRegexSafe(input: string) {
  const match = input.match(/^\/(.+)\/([a-z]*)$/);
  if (!match) return null;
  try {
    return new RegExp(match[1], match[2]);
  } catch (e) {
    return null;
  }
}

export function normalizeDataType (dataType) {
  return dataType.toLowerCase()
    .replace(/\(.+?\)/g, '')
    .replace(/\b(unsigned|zerofill)\b/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function isDateDataType (dataType) {
  const base = normalizeDataType(dataType)

  const dateLikeStarts = [
    'date',
    'time',
    'smalldatetime',
    'year',
    'interval'
  ]

  return dateLikeStarts.some(t => base.startsWith(t))
}

export function isNumericDataType (dataType) {
  if (isDateDataType(dataType)) return false
  const base = normalizeDataType(dataType)
  const numericStarts = [
    'smallint',
    'int',
    'bigint',
    'serial',
    'bigserial',
    'decimal',
    'numeric',
    'real',
    'float',
    'double',
    'money',
    'smallmoney',
    'tinyint',
    'mediumint',
    'bit'
  ]

  return numericStarts.some(t => base.startsWith(t))
}

export function toHtmlTable(
  headers: string[] | null | undefined,
  rows: (string | number | boolean | null | undefined | any)[][]
): string {
  const escape = (val: any) => {
    if (val === null || val === undefined) return ""
    const str = typeof val === "object" ? JSON.stringify(val) : String(val)
    return str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;")
  }

  const headerHtml = headers && headers.length > 0
    ? `<thead><tr>${headers.map((h) => `<th>${escape(h)}</th>`).join("")}</tr></thead>`
    : ""
  const rowsHtml = rows
    .map((row) => `<tr>${row.map((cell) => `<td>${escape(cell)}</td>`).join("")}</tr>`)
    .join("")

  return `<table>${headerHtml}<tbody>${rowsHtml}</tbody></table>`
}
