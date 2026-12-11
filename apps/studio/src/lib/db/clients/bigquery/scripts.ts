// One row per foreign-key column, in the shape BasicDatabaseClient.parseForeignKeyRow
// expects. Callers append the WHERE / ORDER BY.
// BigQuery datasets stand in for schemas and tables are listed without one,
// so no schema columns are selected; foreign keys there carry no referential
// actions either. `dataset` must already be wrapped as an identifier.
export function foreignKeyColumnsSql(dataset: string): string {
  return `
    SELECT
      f.constraint_name,
      f.table_name AS from_table,
      f.column_name AS from_column,
      f.ordinal_position,
      t.table_name AS to_table,
      pk.column_name AS to_column
    FROM ${dataset}.INFORMATION_SCHEMA.KEY_COLUMN_USAGE AS f
    JOIN ${dataset}.INFORMATION_SCHEMA.CONSTRAINT_COLUMN_USAGE AS t
      ON f.constraint_catalog = t.constraint_catalog
      AND f.constraint_schema = t.constraint_schema
      AND f.constraint_name = t.constraint_name
    JOIN ${dataset}.INFORMATION_SCHEMA.TABLE_CONSTRAINTS AS con
      ON f.constraint_catalog = con.constraint_catalog
      AND f.constraint_schema = con.constraint_schema
      AND f.constraint_name = con.constraint_name
    JOIN ${dataset}.INFORMATION_SCHEMA.TABLE_CONSTRAINTS AS pk_constraint
      ON t.table_catalog = pk_constraint.table_catalog
      AND t.table_schema = pk_constraint.table_schema
      AND t.table_name = pk_constraint.table_name
      AND pk_constraint.constraint_type = 'PRIMARY KEY'
    JOIN ${dataset}.INFORMATION_SCHEMA.KEY_COLUMN_USAGE AS pk
      ON pk_constraint.constraint_catalog = pk.constraint_catalog
      AND pk_constraint.constraint_schema = pk.constraint_schema
      AND pk_constraint.constraint_name = pk.constraint_name
      AND pk.ordinal_position = f.position_in_unique_constraint
      AND t.column_name = pk.column_name
  `;
}
