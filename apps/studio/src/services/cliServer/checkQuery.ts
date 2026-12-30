import type { QueryPermission } from "@/cli/protocol";
import type { Dialect, ExecutionType } from "sql-query-identifier";
import type { IdentifyResult } from "sql-query-identifier/lib/defines";
import _ from "lodash";
import { safelyIdentify } from "@/lib/db/sql_tools";

export interface QueryCheck {
  permission: QueryPermission;
  /** Every statement in the SQL, whatever its own permission. */
  statements: ({ permission: QueryPermission } & IdentifyResult)[];
  /** The statements that led to `permission`. */
  affected: ({ permission: QueryPermission } & IdentifyResult)[];
  /** The execution types of `affected`, without duplicates. */
  affectedTypes: ExecutionType[];
}

/** Decides whether `sql` may run with `access`. */
export function checkQuery(
  sql: string,
  dialect: Dialect,
  access: Record<ExecutionType, QueryPermission>,
): QueryCheck {
  const identified = safelyIdentify(sql, { dialect });
  if (identified.queries.length === 0) {
    return {
      permission: "deny",
      statements: [],
      affected: [],
      affectedTypes: [],
    };
  }

  const statements = identified.queries.map((statement) => ({
    permission: access[statement.executionType] ?? "deny",
    ...statement,
  }));

  const denied = statements.filter((s) => s.permission === "deny");
  if (denied.length > 0) {
    return {
      permission: "deny",
      statements,
      affected: denied,
      affectedTypes: _.uniq(denied.map((s) => s.executionType)),
    };
  }

  const asked = statements.filter((s) => s.permission === "always-ask");
  if (asked.length > 0) {
    return {
      permission: "always-ask",
      statements,
      affected: asked,
      affectedTypes: _.uniq(asked.map((s) => s.executionType)),
    };
  }

  return {
    permission: "allow",
    statements,
    affected: statements,
    affectedTypes: _.uniq(statements.map((s) => s.executionType)),
  };
}
