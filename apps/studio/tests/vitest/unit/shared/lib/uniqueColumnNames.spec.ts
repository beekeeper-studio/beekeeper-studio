import { describe, it, expect } from "vitest";
import { uniqueColumnNames } from "@shared/lib/uniqueColumnNames";

describe("uniqueColumnNames", () => {
  it("leaves distinct names alone", () => {
    expect(uniqueColumnNames(["id", "name"])).toEqual(["id", "name"]);
  });

  it("suffixes repeated names", () => {
    // SELECT 1 num, 2 num, 3 num
    expect(uniqueColumnNames(["num", "num", "num"])).toEqual(["num", "num_2", "num_3"]);
  });

  it("does not reuse the name of another real column", () => {
    // SELECT 1 num, 2 num, 3 num_2
    expect(uniqueColumnNames(["num", "num", "num_2"])).toEqual(["num", "num_3", "num_2"]);
  });

  it("keeps null and undefined names as they are", () => {
    expect(uniqueColumnNames([null, "a", undefined, "a"])).toEqual([null, "a", undefined, "a_2"]);
  });
});
