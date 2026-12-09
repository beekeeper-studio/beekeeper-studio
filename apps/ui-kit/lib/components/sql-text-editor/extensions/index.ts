import { sqlCompletionSource, sqlContextComplete } from "./sqlContextComplete";
import { joinCompletionSource, RelationsGetter } from "./joinCompletion";
import { sql, SQLConfig } from "./customSql";
import { removeQueryQuotesExtension } from "./removeQueryQuotes";
import { sqlHighlighter } from "./sqlHighlighter";
import { querySelection } from "./querySelection";
import type { QuerySelectionChangeParams } from "./querySelection";
import { Options } from "sql-query-identifier";

export { applyEntities } from "./customSql";
export { applyDialect } from "./removeQueryQuotes";
export { applySplitQueriesByLine } from "./querySelection";
export { type ColumnsGetter } from "./sqlContextComplete";
export { type RelationsGetter } from "./joinCompletion";
export type { QuerySelectionChangeParams };
export type { KeywordCasing, IdentifierQuoting } from "./vendor/@codemirror/lang-sql/src/complete";

export type SQLExtensionsConfig = SQLConfig & {
  identiferDialect?: Options["dialect"];
  paramTypes?: Options["paramTypes"];
  onQuerySelectionChange?: (params: QuerySelectionChangeParams) => void
  /** Open completions while typing, not only when asked to. Defaults to true. */
  activateOnTyping?: boolean;
  /** Loads foreign keys for JOIN completion. Omit to turn it off. */
  relationsGetter?: RelationsGetter;
  /** One query per line instead of per statement (Redis scripts) */
  splitQueriesByLine?: boolean;
}

/**
 * Get all base SQL extensions
 */
export function extensions(config: SQLExtensionsConfig) {
  return [
    sql(config),
    sqlHighlighter,
    removeQueryQuotesExtension(),
    sqlContextComplete({
      activateOnTyping: config.activateOnTyping,
      triggerAfterOn: !!config.relationsGetter,
    }),
    config.columnsGetter ? sqlCompletionSource(config.columnsGetter) : [],
    config.relationsGetter ? joinCompletionSource(config.relationsGetter) : [],
    querySelection(
      config.identiferDialect,
      config.paramTypes,
      config.onQuerySelectionChange,
      config.splitQueriesByLine
    ),
  ];
}
