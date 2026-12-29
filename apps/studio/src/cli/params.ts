import { z } from "zod";

/** Printed by request-access. Checked before the params are, by CliServer. */
export const tokenProp = z
  .string()
  .describe("Token printed by bks request-access.");

export const tabIdProp = z
  .int({
    error: (issue) =>
      issue.input === undefined
        ? "The id of a tab is needed."
        : `"${issue.input}" is not a tab id.`,
  })
  // Negative for tabs of a connection that isn't saved.
  .refine((id) => id !== 0, {
    error: (issue) => `"${issue.input}" is not a tab id.`,
    params: { hint: "Run `bks tab list` to see the open tabs." },
  })
  .describe("Id of the tab.");

export const tableProp = z
  .string({ error: "A table or view name is needed." })
  .trim()
  .min(1, { error: "A table or view name is needed." })
  .describe("Table or view name.");

export const schemaProp = z
  .string()
  .trim()
  .min(1, { error: "A schema name is needed." })
  .describe("Schema of the entity.");

export const savedQueryIdProp = z
  .int({ error: (issue) => `"${issue.input}" is not a saved query id.` })
  .min(1, { error: (issue) => `"${issue.input}" is not a saved query id.` })
  .describe("Id of the saved query.");
