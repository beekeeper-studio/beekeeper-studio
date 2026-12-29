import { describe, it, expect } from "vitest";
import { Mutators } from "@/lib/data/tools";

describe("Mutators", () => {
  describe("Error handling", () => {
    it("should not throw errors when mutation fails", () => {
      // Create circular reference object
      const circularObj = { a: 1 };
      circularObj.self = circularObj;

      // Test jsonMutator with problematic inputs
      expect(() => Mutators.jsonMutator(circularObj)).not.toThrow();

      // Test bit1Mutator with null/undefined
      expect(() => Mutators.bit1Mutator(null)).not.toThrow();
      expect(() => Mutators.bit1Mutator(undefined)).not.toThrow();

      // Test bitMutator with null input
      expect(() => Mutators.bitMutator('postgresql', null)).not.toThrow();

      // Test genericMutator with non-serializable types
      expect(() => Mutators.genericMutator(Symbol('test'))).not.toThrow();
      expect(() => Mutators.genericMutator(BigInt(123))).not.toThrow();
    });
  });

  describe("BigInt values", () => {
    it("keeps every digit of integers a Number can't hold", () => {
      expect(Mutators.genericMutator(BigInt("1234567890123456789"))).toBe("1234567890123456789");
      expect(Mutators.genericMutator(BigInt("-9007199254740993"))).toBe("-9007199254740993");
    });

    it("still returns Numbers for integers that fit", () => {
      expect(Mutators.genericMutator(BigInt(123))).toBe(123);
      expect(Mutators.genericMutator(BigInt(Number.MAX_SAFE_INTEGER))).toBe(Number.MAX_SAFE_INTEGER);
    });

    it("reads bit(1) flags", () => {
      expect(Mutators.bit1Mutator(BigInt(1))).toBe(1);
      expect(Mutators.bit1Mutator(BigInt(0))).toBe(0);
    });
  });

  describe("resolveTabulatorMutator", () => {
    // Postgres query results name built-in types in upper case (JSONB, JSON)
    it.each(["json", "jsonb", "JSON", "JSONB"])(
      "stringifies %s objects as JSON instead of [object Object]",
      (dataType) => {
        const mutate = Mutators.resolveTabulatorMutator(dataType, "postgresql");
        expect(String(mutate({ a: 1 }))).toBe('{"a":1}');
      }
    );
  });
});
