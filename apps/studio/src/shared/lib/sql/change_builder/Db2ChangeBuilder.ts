import { AlterTableSpec, CreateIndexSpec, Dialect, DropIndexSpec, SchemaItem } from "@shared/lib/dialects/models";
import { Db2Data } from "@shared/lib/dialects/db2";
import { ChangeBuilderBase } from "./ChangeBuilderBase";

/**
 * ALTER TABLE for Db2 LUW. Each change is its own statement, and changes that
 * leave the table in "reorg pending" state (dropped columns, changed
 * nullability or type) end with a REORG so the table stays usable.
 */
export class Db2ChangeBuilder extends ChangeBuilderBase {
  dialect: Dialect = 'db2'

  wrapIdentifier = Db2Data.wrapIdentifier
  wrapLiteral = Db2Data.wrapLiteral
  escapeString = Db2Data.escapeString

  get multiStatementMode(): boolean {
    return true
  }

  addColumn(item: SchemaItem) {
    if (!item.columnName || !item.dataType) {
      throw new Error("can't add a column without name or data type")
    }
    return [
      'ADD COLUMN',
      this.wrapIdentifier(item.columnName),
      this.wrapLiteral(item.dataType),
      item.nullable ? null : 'NOT NULL',
      item.defaultValue ? `DEFAULT ${this.wrapLiteral(item.defaultValue)}` : null,
    ].filter((i) => !!i).join(" ")
  }

  alterType(column: string, newType: string) {
    return `ALTER COLUMN ${this.wrapIdentifier(column)} SET DATA TYPE ${this.wrapLiteral(newType)}`
  }

  // Db2 clears a comment with an empty string; NULL is not allowed.
  setComment(column: string, newComment: string | null): string | null {
    return `COMMENT ON COLUMN ${this.tableName}.${this.wrapIdentifier(column)} IS '${this.escapeString(newComment || '') ?? ''}'`
  }

  alterTable(spec: AlterTableSpec): string | null {
    const sql = super.alterTable(spec)
    // A new column's comment is a statement of its own in Db2.
    const comments = (spec.adds || [])
      .filter((item) => item.comment)
      .map((item) => this.setComment(item.columnName, item.comment))
    if (!comments.length) return sql
    return [sql?.replace(/;\s*$/, ''), ...comments].filter((s) => !!s).join(';') + ';'
  }

  endSql(spec: AlterTableSpec): string | null {
    const needsReorg = (spec.drops?.length ?? 0) > 0 ||
      (spec.alterations || []).some((a) => a.changeType === 'nullable' || a.changeType === 'dataType')
    return needsReorg ? this.reorg() : null
  }

  reorg(): string {
    return `CALL SYSPROC.ADMIN_CMD('REORG TABLE ${this.tableName.replaceAll("'", "''")}')`
  }

  singleIndex(spec: CreateIndexSpec): string {
    if (!spec.columns?.length) {
      throw new Error("Indexes require at least one column")
    }
    const unique = spec.unique ? 'UNIQUE ' : ''
    const columns = spec.columns.map((c) => `${this.wrapIdentifier(c.name)} ${c.order || 'ASC'}`).join(', ')
    const name = spec.name ? this.indexName(spec.name) : ''
    return `CREATE ${unique}INDEX ${name} ON ${this.tableName} (${columns})`
  }

  dropIndexes(drops: DropIndexSpec[]): string | null {
    if (!drops?.length) return null
    return drops.map((spec) => `DROP INDEX ${this.indexName(spec.name)}`).join(";")
  }

  /** Index names are schema objects; keep them in the table's schema. */
  private indexName(name: string): string {
    return this.schema ? `${this.wrapIdentifier(this.schema)}.${this.wrapIdentifier(name)}` : this.wrapIdentifier(name)
  }
}
