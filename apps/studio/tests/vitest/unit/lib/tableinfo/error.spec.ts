import { describe, it, expect } from "vitest";
import { formatErrorMessage } from "@/lib/tableinfo/error";

describe("formatErrorMessage", () => {
  it("extracts the message from an Error instance", () => {
    expect(formatErrorMessage(new Error("column does not exist"))).toBe(
      "column does not exist"
    );
  });

  it("returns non-empty strings directly", () => {
    expect(formatErrorMessage("permission denied")).toBe("permission denied");
  });

  it("extracts message from plain objects", () => {
    expect(formatErrorMessage({ message: "constraint failed" })).toBe(
      "constraint failed"
    );
  });

  it("joins messages from an array of errors", () => {
    expect(
      formatErrorMessage([
        new Error("first error"),
        "second error",
        { message: "third error" },
      ])
    ).toBe("first error; second error; third error");
  });

  it("returns a fallback message for null, undefined, or empty values", () => {
    expect(formatErrorMessage(null)).toBe("An unknown error occurred");
    expect(formatErrorMessage(undefined)).toBe("An unknown error occurred");
    expect(formatErrorMessage("   ")).toBe("An unknown error occurred");
    expect(formatErrorMessage([])).toBe("An unknown error occurred");
  });
});
