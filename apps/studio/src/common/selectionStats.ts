export interface NumericStats {
  /** How many selected cells hold a number. */
  count: number;
  sum: number;
  avg: number;
  min: number;
  max: number;
}

export interface SelectionStats {
  /** Every selected cell, nulls included. */
  count: number;
  /** Different non-null values. */
  distinct: number;
  nulls: number;
  /** Only present when at least one selected cell holds a number. */
  numeric: NumericStats | null;
}

function isNull(value: unknown): boolean {
  return value === null || value === undefined;
}

/** A number, a bigint, or a string that is entirely a finite number. */
function toNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "string") {
    const text = value.trim();
    if (text === "") return null;
    const parsed = Number(text);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/** Key that tells values apart, so `1` and `"1"` or two equal dates count once each. */
function distinctKey(value: unknown): string {
  if (value instanceof Date) return `date:${value.getTime()}`;
  if (typeof value === "object") {
    try {
      return `json:${JSON.stringify(value)}`;
    } catch {
      return `str:${String(value)}`;
    }
  }
  return `${typeof value}:${String(value)}`;
}

/** Drops the float noise of a sum such as 0.1 + 0.2. */
function tidy(value: number): number {
  return Number(value.toPrecision(12));
}

/** Summary statistics of the selected cell values, given row by row or flat. */
export function computeSelectionStats(values: unknown[][] | unknown[]): SelectionStats {
  const seen = new Set<string>();
  let count = 0;
  let nulls = 0;
  let numbers = 0;
  let sum = 0;
  let min = Infinity;
  let max = -Infinity;

  const visit = (value: unknown) => {
    count++;
    if (isNull(value)) {
      nulls++;
      return;
    }
    seen.add(distinctKey(value));
    const number = toNumber(value);
    if (number === null) return;
    numbers++;
    sum += number;
    if (number < min) min = number;
    if (number > max) max = number;
  };

  for (const item of values) {
    if (Array.isArray(item)) item.forEach(visit);
    else visit(item);
  }

  return {
    count,
    distinct: seen.size,
    nulls,
    numeric: numbers === 0 ? null : {
      count: numbers,
      sum: tidy(sum),
      avg: tidy(sum / numbers),
      min,
      max,
    },
  };
}
