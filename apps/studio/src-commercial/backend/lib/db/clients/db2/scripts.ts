// Catalog queries for Db2 LUW (SYSCAT views). Aliases are quoted lower case
// so rows come back with the keys the client reads, since Db2 folds
// unquoted names to upper case. Callers append WHERE / ORDER BY clauses.

/** Schemas Db2 creates for itself, hidden from the schema list. */
export const systemSchemas = [
  'NULLID', 'SQLJ', 'SYSCAT', 'SYSFUN', 'SYSIBM', 'SYSIBMADM', 'SYSIBMINTERNAL',
  'SYSIBMTS', 'SYSPROC', 'SYSPUBLIC', 'SYSSTAT', 'SYSTOOLS',
]

/** SYSCAT.TABLES.TYPE values: T table, V view, S materialized query table. */
export const tablesSql = `
  SELECT TRIM(TABSCHEMA) AS "schema", TABNAME AS "name", TYPE AS "type"
  FROM SYSCAT.TABLES
`

export const columnsSql = `
  SELECT
    TRIM(c.TABSCHEMA) AS "schema",
    c.TABNAME AS "table",
    c.COLNAME AS "column",
    c.COLNO AS "position",
    c.TYPENAME AS "type",
    c.LENGTH AS "length",
    c.SCALE AS "scale",
    c.CODEPAGE AS "codepage",
    c.NULLS AS "nulls",
    c.DEFAULT AS "default",
    c.GENERATED AS "generated",
    c.IDENTITY AS "identity",
    c.TEXT AS "expression",
    c.REMARKS AS "comment"
  FROM SYSCAT.COLUMNS c
`

export const primaryKeysSql = `
  SELECT k.COLNAME AS "column", k.COLSEQ AS "position"
  FROM SYSCAT.TABCONST t
  JOIN SYSCAT.KEYCOLUSE k
    ON k.CONSTNAME = t.CONSTNAME AND k.TABSCHEMA = t.TABSCHEMA AND k.TABNAME = t.TABNAME
  WHERE t.TYPE = 'P' AND t.TABSCHEMA = ? AND t.TABNAME = ?
  ORDER BY k.COLSEQ
`

// One row per foreign-key column, in the shape
// BasicDatabaseClient.parseForeignKeyRow expects. The referenced key's
// columns are matched to the foreign key's by position.
export const foreignKeyColumnsSql = `
  SELECT
    r.CONSTNAME AS "constraint_name",
    TRIM(r.TABSCHEMA) AS "from_schema",
    r.TABNAME AS "from_table",
    fk.COLNAME AS "from_column",
    TRIM(r.REFTABSCHEMA) AS "to_schema",
    r.REFTABNAME AS "to_table",
    pk.COLNAME AS "to_column",
    fk.COLSEQ AS "ordinal_position",
    CASE r.UPDATERULE WHEN 'R' THEN 'RESTRICT' ELSE 'NO ACTION' END AS "on_update",
    CASE r.DELETERULE
      WHEN 'C' THEN 'CASCADE'
      WHEN 'N' THEN 'SET NULL'
      WHEN 'R' THEN 'RESTRICT'
      ELSE 'NO ACTION'
    END AS "on_delete"
  FROM SYSCAT.REFERENCES r
  JOIN SYSCAT.KEYCOLUSE fk
    ON fk.CONSTNAME = r.CONSTNAME AND fk.TABSCHEMA = r.TABSCHEMA AND fk.TABNAME = r.TABNAME
  JOIN SYSCAT.KEYCOLUSE pk
    ON pk.CONSTNAME = r.REFKEYNAME AND pk.TABSCHEMA = r.REFTABSCHEMA
    AND pk.TABNAME = r.REFTABNAME AND pk.COLSEQ = fk.COLSEQ
`

export const indexesSql = `
  SELECT
    TRIM(i.INDSCHEMA) AS "index_schema",
    i.INDNAME AS "name",
    TRIM(i.TABSCHEMA) AS "schema",
    i.TABNAME AS "table",
    i.UNIQUERULE AS "unique_rule",
    c.COLNAME AS "column",
    c.COLORDER AS "column_order"
  FROM SYSCAT.INDEXES i
  JOIN SYSCAT.INDEXCOLUSE c ON c.INDSCHEMA = i.INDSCHEMA AND c.INDNAME = i.INDNAME
  WHERE i.TABSCHEMA = ? AND i.TABNAME = ?
  ORDER BY i.INDNAME, c.COLSEQ
`

export const triggersSql = `
  SELECT
    TRIGNAME AS "name",
    TRIM(TABSCHEMA) AS "schema",
    TABNAME AS "table",
    CASE TRIGTIME WHEN 'A' THEN 'AFTER' WHEN 'B' THEN 'BEFORE' ELSE 'INSTEAD OF' END AS "timing",
    CASE TRIGEVENT WHEN 'I' THEN 'INSERT' WHEN 'U' THEN 'UPDATE' ELSE 'DELETE' END AS "event",
    TEXT AS "text"
  FROM SYSCAT.TRIGGERS
  WHERE TABSCHEMA = ? AND TABNAME = ?
  ORDER BY TRIGNAME
`

export const routinesSql = `
  SELECT
    TRIM(ROUTINESCHEMA) AS "schema",
    ROUTINENAME AS "name",
    SPECIFICNAME AS "specific_name",
    ROUTINETYPE AS "type"
  FROM SYSCAT.ROUTINES
  WHERE ROUTINETYPE IN ('F', 'P') AND ORIGIN IN ('Q', 'E')
`

/** ROWTYPE: P in, O out, B in/out, C result (function return value). */
export const routineParamsSql = `
  SELECT
    TRIM(ROUTINESCHEMA) AS "schema",
    SPECIFICNAME AS "specific_name",
    PARMNAME AS "name",
    ROWTYPE AS "row_type",
    TYPENAME AS "type",
    LENGTH AS "length",
    SCALE AS "scale",
    ORDINAL AS "ordinal"
  FROM SYSCAT.ROUTINEPARMS
`
