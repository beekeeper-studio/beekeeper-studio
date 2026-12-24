// One row per foreign-key column, in the shape BasicDatabaseClient.parseForeignKeyRow
// expects. Callers append the WHERE / ORDER BY.
// Redshift does not support generate_subscripts, so key positions come from
// the same 32-value range PostgreSQL 8 uses for information_schema.
export const foreignKeyColumnsSql = `
  SELECT
    c.conname AS constraint_name,
    n.nspname AS from_schema,
    t.relname AS from_table,
    a.attname AS from_column,
    nf.nspname AS to_schema,
    tf.relname AS to_table,
    af.attname AS to_column,
    pos.n AS ordinal_position,
    CASE c.confupdtype::text
      WHEN 'a' THEN 'NO ACTION'
      WHEN 'r' THEN 'RESTRICT'
      WHEN 'c' THEN 'CASCADE'
      WHEN 'n' THEN 'SET NULL'
      WHEN 'd' THEN 'SET DEFAULT'
      ELSE c.confupdtype::text
    END AS on_update,
    CASE c.confdeltype::text
      WHEN 'a' THEN 'NO ACTION'
      WHEN 'r' THEN 'RESTRICT'
      WHEN 'c' THEN 'CASCADE'
      WHEN 'n' THEN 'SET NULL'
      WHEN 'd' THEN 'SET DEFAULT'
      ELSE c.confdeltype::text
    END AS on_delete
  FROM pg_constraint c
    JOIN pg_class t ON c.conrelid = t.oid
    JOIN pg_namespace n ON t.relnamespace = n.oid
    JOIN (
      SELECT 1 AS n
      UNION ALL SELECT 2
      UNION ALL SELECT 3
      UNION ALL SELECT 4
      UNION ALL SELECT 5
      UNION ALL SELECT 6
      UNION ALL SELECT 7
      UNION ALL SELECT 8
      UNION ALL SELECT 9
      UNION ALL SELECT 10
      UNION ALL SELECT 11
      UNION ALL SELECT 12
      UNION ALL SELECT 13
      UNION ALL SELECT 14
      UNION ALL SELECT 15
      UNION ALL SELECT 16
      UNION ALL SELECT 17
      UNION ALL SELECT 18
      UNION ALL SELECT 19
      UNION ALL SELECT 20
      UNION ALL SELECT 21
      UNION ALL SELECT 22
      UNION ALL SELECT 23
      UNION ALL SELECT 24
      UNION ALL SELECT 25
      UNION ALL SELECT 26
      UNION ALL SELECT 27
      UNION ALL SELECT 28
      UNION ALL SELECT 29
      UNION ALL SELECT 30
      UNION ALL SELECT 31
      UNION ALL SELECT 32
    ) pos ON true
    JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = (c.conkey)[pos.n]
    JOIN pg_class tf ON c.confrelid = tf.oid
    JOIN pg_namespace nf ON tf.relnamespace = nf.oid
    JOIN pg_attribute af ON af.attrelid = tf.oid AND af.attnum = (c.confkey)[pos.n]
  WHERE c.contype = 'f'
    AND n.nspname NOT LIKE 'pg_%'
`;
