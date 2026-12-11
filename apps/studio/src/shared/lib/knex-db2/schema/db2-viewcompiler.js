// Db2 views: CREATE OR REPLACE works, column renames and defaults do not.

/* eslint-disable */
const ViewCompiler_PG = require('knex/lib/dialects/postgres/schema/pg-viewcompiler')
/* eslint-enable */

class ViewCompiler_Db2 extends ViewCompiler_PG {
  renameColumn() {
    throw new Error('Db2 cannot rename a view column; create the view again')
  }

  defaultTo() {
    throw new Error('Db2 views have no column defaults')
  }

  createMaterializedView() {
    throw new Error('Db2 materialized query tables are not supported by knex')
  }
}

module.exports = ViewCompiler_Db2
