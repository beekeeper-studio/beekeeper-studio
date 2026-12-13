import { describe, it, expect } from "vitest";
import { computeSelectionStats } from "@/common/selectionStats";

describe("computeSelectionStats", () => {
  it("counts cells, distinct values and nulls", () => {
    const stats = computeSelectionStats([["a", "b"], ["a", null], [undefined, "c"]]);
    expect(stats.count).toBe(6);
    expect(stats.distinct).toBe(3);
    expect(stats.nulls).toBe(2);
    expect(stats.numeric).toBeNull();
  });

  it("accepts a flat list", () => {
    expect(computeSelectionStats([1, 2, 2]).distinct).toBe(2);
  });

  it("computes sum, avg, min and max of numbers", () => {
    const stats = computeSelectionStats([[1, 2], [3, 6]]);
    expect(stats.numeric).toEqual({ count: 4, sum: 12, avg: 3, min: 1, max: 6 });
  });

  it("reads numeric strings and bigints, and skips other text", () => {
    const stats = computeSelectionStats([["10", " 2.5 ", "abc", "", BigInt(5)]]);
    expect(stats.numeric).toMatchObject({ count: 3, sum: 17.5, min: 2.5, max: 10 });
    expect(stats.numeric!.avg).toBeCloseTo(17.5 / 3, 8);
    expect(stats.distinct).toBe(5);
  });

  it("ignores NaN and Infinity", () => {
    const stats = computeSelectionStats([[NaN, Infinity, 4]]);
    expect(stats.numeric).toEqual({ count: 1, sum: 4, avg: 4, min: 4, max: 4 });
  });

  it("avoids float noise in the sum", () => {
    expect(computeSelectionStats([0.1, 0.2]).numeric!.sum).toBe(0.3);
  });

  it("tells 1 and '1' apart when counting distinct values", () => {
    expect(computeSelectionStats([1, "1"]).distinct).toBe(2);
  });

  it("counts equal dates and objects once", () => {
    const stats = computeSelectionStats([
      new Date(0), new Date(0), { a: 1 }, { a: 1 },
    ]);
    expect(stats.distinct).toBe(2);
  });

  it("handles an empty selection", () => {
    expect(computeSelectionStats([])).toEqual({ count: 0, distinct: 0, nulls: 0, numeric: null });
  });
});
