/** Rows per statement that run_query returns when the call doesn't say. */
export const DEFAULT_MAX_ROWS = 100;

/** Longest text kept in one cell of a query result. A single large value can fill a model's context on its own. */
export const MAX_CELL_LENGTH = 1_000;
