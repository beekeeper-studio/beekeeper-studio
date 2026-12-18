import TableCompiler_Oracle from "knex/lib/dialects/oracle/schema/oracle-tablecompiler.js";

// Knex runs column "additional" queries before alterTable(). For increments()
// and bigincrements(), that additional query is an anonymous block which
// creates the sequence and then does `SELECT cols.column_name INTO PK_NAME`
// from the primary-key constraint. SqlGenerator also calls table.primary(),
// and increments() then omits an inline primary key, so the constraint is a
// later ALTER TABLE. The lookup runs first, finds no row, and raises
// ORA-01403. The sequence (DDL) is already committed and the trigger is never
// created.
//
// Only tables with an increments column need the primary key moved ahead of
// that block. Every other Oracle create keeps Knex's own order.
export default class TableCompiler_Oracledb extends TableCompiler_Oracle {
  create(ifNot, like) {
    if (!this._hasIncrementsColumns()) {
      return super.create(ifNot, like);
    }

    const columnBuilders = this.getColumns();
    const columns = columnBuilders.map((col) => col.toSQL());
    const columnTypes = this.getColumnTypes(columns);
    if (this.createAlterTableMethods) {
      this.alterTableForCreate(columnTypes);
    }
    this.createQuery(columnTypes, ifNot, like);
    this._addPrimaryKeysBeforeAutoIncrement();
    this.columnQueries(columns);
    delete this.single.comment;
    this.alterTable();
  }

  _hasIncrementsColumns() {
    return (this.grouped.columns || []).some((column) => {
      const type = column.builder && column.builder._type;
      return typeof type === "string" && type.toLowerCase().includes("increments");
    });
  }

  _addPrimaryKeysBeforeAutoIncrement() {
    const alterTable = this.grouped.alterTable || [];
    const primaries = [];
    const rest = [];
    for (const statement of alterTable) {
      if (statement.method === "primary") {
        primaries.push(statement);
      } else {
        rest.push(statement);
      }
    }
    this.grouped.alterTable = rest;
    for (const statement of primaries) {
      this.primary.apply(this, statement.args);
    }
  }
}
