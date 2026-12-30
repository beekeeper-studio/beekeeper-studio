import _ from 'lodash';
import { ExtendedTableColumn } from '@/lib/db/models';
import {
  AlterTableSpec,
  CreateIndexSpec,
  Dialect,
  DropIndexSpec,
  SchemaItem,
  SchemaItemChange,
} from '@shared/lib/dialects/models';
import { ChangeBuilderBase } from './ChangeBuilderBase';
import { HanaData } from '../../dialects/hana';

const { wrapIdentifier: wI, escapeString: eS, wrapLiteral: wL } = HanaData;

export class HanaChangeBuilder extends ChangeBuilderBase {
  dialect: Dialect = 'hana';
  existingColumns: ExtendedTableColumn[];
  wrapIdentifier = wI;
  wrapLiteral = wL;
  escapeString = eS;

  constructor(table: string, schema?: string, existingColumns: ExtendedTableColumn[] = []) {
    super(table, schema);
    this.existingColumns = existingColumns;
  }

  private wrapSchemaObject(name: string): string {
    return this.schema
      ? `${this.wrapIdentifier(this.schema)}.${this.wrapIdentifier(name)}`
      : this.wrapIdentifier(name);
  }

  addColumn(item: SchemaItem): string {
    if (!item.columnName || !item.dataType) {
      throw new Error("can't add a column without name or data type");
    }

    const parts = [
      this.wrapIdentifier(item.columnName),
      this.wrapLiteral(item.dataType),
      item.defaultValue ? `DEFAULT ${this.wrapLiteral(item.defaultValue)}` : null,
      item.nullable === false ? 'NOT NULL' : item.nullable === true ? 'NULL' : null,
      item.extra || null,
      item.comment ? `COMMENT ${this.escapeString(item.comment, true)}` : null,
    ].filter((i) => !!i);

    return `ADD (${parts.join(' ')})`;
  }

  dropColumn(column: string): string {
    return `DROP (${this.wrapIdentifier(column)})`;
  }

  /**
   * SAP HANA requires the column's full data type inside ALTER TABLE ... ALTER (...),
   * and clears defaults with `DEFAULT NULL` rather than `DROP DEFAULT`.
   */
  alterColumns(items: SchemaItemChange[]): string[] {
    const filtered = items
      .filter(this.nameFilter)
      .filter(this.alterFilter)
      .filter((c) => c.changeType === 'dataType' || c.changeType === 'defaultValue' || c.changeType === 'nullable');

    const grouped = _.groupBy(filtered, 'columnName');
    const existingMap = new Map(this.existingColumns.map((c) => [c.columnName, c]));

    return Object.entries(grouped)
      .map(([columnName, changes]) => {
        const existing = existingMap.get(columnName);
        const typeChange = changes.find((c) => c.changeType === 'dataType');
        const defaultChange = changes.find((c) => c.changeType === 'defaultValue');
        const nullableChange = changes.find((c) => c.changeType === 'nullable');

        const dataType = typeChange?.newValue != null
          ? String(typeChange.newValue)
          : existing?.dataType;

        if (!dataType) {
          throw new Error(`Unable to determine data type for SAP HANA column ${columnName}`);
        }

        const parts: string[] = [
          this.wrapIdentifier(columnName),
          this.wrapLiteral(dataType),
        ];

        if (defaultChange) {
          if (defaultChange.newValue === null || defaultChange.newValue === '') {
            parts.push('DEFAULT NULL');
          } else {
            parts.push(`DEFAULT ${this.wrapLiteral(String(defaultChange.newValue))}`);
          }
        }

        if (nullableChange) {
          parts.push(nullableChange.newValue ? 'NULL' : 'NOT NULL');
        }

        return `ALTER (${parts.join(' ')})`;
      })
      .filter((s) => !!s);
  }

  /**
   * SAP HANA uses a standalone RENAME COLUMN statement rather than ALTER TABLE ... RENAME COLUMN.
   * The new column name must be unqualified.
   */
  renameColumn(column: string, newName: string): string {
    return `RENAME COLUMN ${this.tableName}.${this.wrapIdentifier(column)} TO ${this.wrapIdentifier(newName)}`;
  }

  alterTable(spec: AlterTableSpec): string {
    const initial = this.initialSql(spec);
    const end = this.endSql(spec);
    const beginning = `ALTER TABLE ${this.tableName}`;
    const alterations = [
      ...this.addColumns(spec.adds || []),
      ...this.dropColumns(spec.drops || []),
      ...this.alterColumns(spec.alterations || []),
    ].filter((i) => !_.isEmpty(i));

    const alterStatements = alterations.map((a) => `${beginning} ${a}`).join(';');
    // Standalone RENAME COLUMN statements (do not prepend ALTER TABLE)
    const renameStatements = this.renames(spec.alterations || []).join(';');
    const commentStatements = this.alterComments(spec.alterations || []).join(';');

    const results = [
      initial,
      alterStatements,
      renameStatements,
      commentStatements,
      end,
    ]
      .filter((sql) => !!sql)
      .join(';');

    if (results.length) {
      return results.endsWith(';') ? results : `${results};`;
    }
    return null;
  }

  singleIndex(spec: CreateIndexSpec): string {
    const unique = spec.unique ? 'UNIQUE ' : '';
    const name = spec.name ? this.wrapSchemaObject(spec.name) : '';
    const table = this.tableName;
    if (!spec.columns?.length) {
      throw new Error('Indexes require at least one column');
    }
    const columns = spec.columns
      .map((c) => `${this.wrapIdentifier(c.name)}${c.order ? ` ${c.order}` : ''}`)
      .join(', ');

    return `CREATE ${unique}INDEX ${name} ON ${table} (${columns})`;
  }

  dropIndexes(drops: DropIndexSpec[]): string | null {
    if (!drops?.length) return null;
    return drops
      .map((spec) => `DROP INDEX ${this.wrapSchemaObject(spec.name)}`)
      .join(';');
  }
}
