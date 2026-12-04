import _ from "lodash";
import {
  ColumnType,
  defaultEscapeString,
  defaultWrapLiteral,
  DialectData,
  SpecialTypes,
} from "./models";

// SAP (Sybase) Adaptive Server Enterprise. T-SQL like SQL Server, but older:
// no `;` statement separator, no OFFSET/FETCH, no multi-row VALUES, no OUTPUT.
const types = [
  ...SpecialTypes,
  'int', 'bigint', 'smallint', 'tinyint', 'unsigned int', 'unsigned bigint', 'unsigned smallint',
  'bit', 'decimal', 'numeric', 'money', 'smallmoney', 'float', 'real',
  'date', 'time', 'datetime', 'smalldatetime', 'bigdatetime', 'bigtime',
  'char', 'varchar', 'nchar', 'nvarchar', 'unichar', 'univarchar', 'text', 'unitext',
  'binary', 'varbinary', 'image', 'timestamp',
]

const supportsLength = [
  'char', 'varchar', 'nchar', 'nvarchar', 'unichar', 'univarchar', 'binary', 'varbinary', 'decimal', 'numeric'
]

const defaultLength = (t: string) => t.includes('var') ? 255 : 8

const UNWRAPPER = /^\[(.*)\]$/

export const SybaseData: DialectData = {
  sqlLabel: "SQL",
  defaultSchema: 'dbo',
  columnTypes: types.map((t) => new ColumnType(t, supportsLength.includes(t), defaultLength(t))),
  // ASE only enforces referential integrity as RESTRICT
  constraintActions: ['NO ACTION'],
  wrapIdentifier: (value) => _.isString(value) ?
    (value !== '*' ? `[${value.replace(/\]/g, ']]')}]` : '*') : value,
  editorFriendlyIdentifier: (s) => s,
  wrapLiteral: defaultWrapLiteral,
  requireDataset: false,
  disallowedSortColumns: ['text', 'unitext', 'image'],
  unwrapIdentifier(value: string) {
    const matched = value.match(UNWRAPPER);
    return matched ? matched[1] : value;
  },
  escapeString: defaultEscapeString,
  usesOffsetPagination: true,
  textEditorMode: "text/x-mssql",
  disabledFeatures: {
    shell: true,
    comments: true,
    manualCommit: true,
    transactions: true,
    alter: {
      everything: true,
      multiStatement: true,
      renameSchema: true,
      renameTable: true,
      renameView: true,
      reorderColumn: true,
      indexes: true,
    },
    createIndex: true,
    createTable: true,
    duplicateTable: true,
    importFromFile: true,
    dropSchema: true,
    collations: true,
    addDatabase: true,
    triggers: false,
    constraints: {
      onUpdate: true,
      onDelete: true,
    },
    informationSchema: {
      extra: true
    },
  },
}
