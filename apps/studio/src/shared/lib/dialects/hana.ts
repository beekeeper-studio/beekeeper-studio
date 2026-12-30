import { ColumnType, defaultEscapeString, defaultWrapLiteral, DialectData, SpecialTypes } from "./models";

const types = [
  ...SpecialTypes,
  'nvarchar',
  'nclob',
  'varchar',
  'clob',
  'varbinary',
  'binary',
  'blob',
  'tinyint',
  'smallint',
  'integer',
  'bigint',
  'decimal',
  'smalldecimal',
  'real',
  'double',
  'boolean',
  'date',
  'time',
  'timestamp',
  'seconddate',
  'real_vector',
  'st_point',
  'st_geometry',
];

const supportsLength = [
  'nvarchar',
  'varchar',
  'varbinary',
  'binary',
  'decimal',
  'real_vector',
];

const defaultLength = (t: string): number => {
  if (t === 'decimal') return 18;
  if (t === 'real_vector') return 1536;
  return 255;
};

const UNWRAPPER = /^"(.*)"$/;

export const HanaData: DialectData = {
  sqlLabel: 'SQL',
  columnTypes: types.map((t) => new ColumnType(t, supportsLength.includes(t), defaultLength(t))),
  // SAP HANA supports RESTRICT, CASCADE, SET NULL, and SET DEFAULT (no NO ACTION)
  constraintActions: ['RESTRICT', 'CASCADE', 'SET NULL', 'SET DEFAULT'],
  escapeString: defaultEscapeString,
  wrapLiteral: defaultWrapLiteral,
  wrapIdentifier: (value: string): string => {
    if (!value || value === '*') return value;
    return `"${value.replaceAll(/"/g, '""')}"`;
  },
  editorFriendlyIdentifier: (s: string) => s,
  usesOffsetPagination: true,
  requireDataset: false,
  importDataType: {
    stringType: 'nvarchar(255)',
    longStringType: 'nclob',
    dateType: 'timestamp',
    booleanType: 'boolean',
    integerType: 'bigint',
    numberType: 'decimal(18, 4)',
    defaultType: 'nvarchar(255)',
  },
  unwrapIdentifier(value: string): string {
    const matched = value.match(UNWRAPPER);
    return matched ? matched[1].replaceAll(/""/g, '"') : value;
  },
  textEditorMode: 'text/x-sql',
  disabledFeatures: {
    shell: true,
    backup: true,
    addDatabase: true,
    initialSort: true,
    informationSchema: {
      extra: true,
    },
    alter: {
      renameSchema: true,
      renameView: true,
      reorderColumn: true,
      multiStatement: true,
    },
  },
  notices: {},
  defaultColumnType: 'nvarchar(255)',
};
