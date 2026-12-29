import { describe, it, expect } from "vitest";
import { checkQuery } from "@/services/cliServer/methods/executeQuery";

const readOnly = {
  LISTING: "allow",
  INFORMATION: "allow",
  MODIFICATION: "deny",
  ANON_BLOCK: "deny",
  TRANSACTION: "allow",
  UNKNOWN: "deny",
} as const;

describe("checkQuery", () => {
  it("allows a statement whose execution type was granted", () => {
    expect(checkQuery("select 1", "psql", readOnly)).toMatchObject({
      permission: "allow",
      statements: [{ text: "select 1", executionType: "LISTING" }],
    });
  });

  it("denies when a statement is denied", () => {
    expect(
      checkQuery("select 1; delete from t;", "psql", readOnly),
    ).toMatchObject({
      permission: "deny",
      affected: [{ text: "delete from t;" }],
      affectedTypes: ["MODIFICATION"],
    });
  });

  it("asks when a statement is always-ask", () => {
    expect(
      checkQuery("select 1; delete from t;", "psql", {
        ...readOnly,
        MODIFICATION: "always-ask",
      }),
    ).toMatchObject({
      permission: "always-ask",
      affected: [{ text: "delete from t;" }],
      affectedTypes: ["MODIFICATION"],
    });
  });

  it("denies rather than asks when a query has both deny and always-ask", () => {
    expect(
      checkQuery("select 1; delete from t;", "psql", {
        ...readOnly,
        LISTING: "always-ask",
      }),
    ).toHaveProperty("permission", "deny");
  });

  it("denies empty sql", () => {
    expect(checkQuery("  ", "psql", readOnly)).toHaveProperty(
      "permission",
      "deny",
    );
    expect(checkQuery("-- hi", "psql", readOnly)).toHaveProperty(
      "permission",
      "deny",
    );
  });

  it("allows transaction statements", () => {
    expect(
      checkQuery("begin; select 1; commit;", "psql", readOnly),
    ).toHaveProperty("permission", "allow");
  });
});
