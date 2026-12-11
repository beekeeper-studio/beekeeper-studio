import { ColumnType, defaultConstraintActions, defaultEscapeString, defaultWrapIdentifier, defaultWrapLiteral, DialectData } from "./models"

const types = [
  'smallint',
  'integer',
  'bigint',
  'decimal',
  'decfloat',
  'real',
  'double',
  'char',
  'varchar',
  'clob',
  'graphic',
  'vargraphic',
  'dbclob',
  'binary',
  'varbinary',
  'blob',
  'boolean',
  'date',
  'time',
  'timestamp',
  'xml',
]

const supportsLength = ['char', 'varchar', 'graphic', 'vargraphic', 'binary', 'varbinary', 'decimal', 'clob', 'blob', 'dbclob']

const defaultLength = (t: string) => {
  if (t === 'decimal') return 10
  if (t.endsWith('lob')) return 1048576
  return t.startsWith('var') ? 255 : 1
}

const UNWRAPPER = /^"(.*)"$/

export const Db2Data: DialectData = {
  sqlLabel: "SQL",
  columnTypes: types.map((t) => new ColumnType(t, supportsLength.includes(t), defaultLength(t))),
  // Db2 has no ON DELETE SET DEFAULT.
  constraintActions: [...defaultConstraintActions.filter((a) => a !== 'SET DEFAULT'), 'RESTRICT'],
  escapeString: defaultEscapeString,
  wrapLiteral: defaultWrapLiteral,
  wrapIdentifier: defaultWrapIdentifier,
  editorFriendlyIdentifier: (s) => s,
  usesOffsetPagination: true,
  requireDataset: false,
  importDataType: {
    stringType: 'varchar(255)',
    longStringType: 'clob',
    dateType: 'date',
    booleanType: 'boolean',
    integerType: 'integer',
    numberType: 'double',
    defaultType: 'varchar(255)'
  },
  unwrapIdentifier(value: string) {
    const matched = value.match(UNWRAPPER);
    return matched ? matched[1] : value;
  },
  textEditorMode: "text/x-sql",
  disabledFeatures: {
    // A Db2 database is created with the CLP, not SQL.
    addDatabase: true,
    shell: true,
    backup: true,
    export: {
      sql: true
    },
    informationSchema: {
      extra: true
    },
    alter: {
      renameSchema: true,
      renameView: true,
      reorderColumn: true,
    },
    // Db2 only updates ON UPDATE NO ACTION / RESTRICT.
    constraints: {
      onUpdate: true,
    },
  },
  notices: {
  },
  defaultColumnType: 'varchar(255)',
}
