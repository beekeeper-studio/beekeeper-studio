// Db2 LUW 11.5 has no IF EXISTS / IF NOT EXISTS on DDL. A compound statement
// that ignores the "undefined object" (42704) or "already exists" (42710)
// SQLSTATE does the same in one statement.

const UNDEFINED_OBJECT = '42704'
const DUPLICATE_OBJECT = '42710'

function ignoringSqlState(sql, sqlstate) {
  const quoted = sql.replace(/'/g, "''")
  return `begin declare continue handler for sqlstate '${sqlstate}' begin end; execute immediate '${quoted}'; end`
}

module.exports = { ignoringSqlState, UNDEFINED_OBJECT, DUPLICATE_OBJECT }
