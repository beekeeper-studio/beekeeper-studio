import { z } from "zod";

export const connectionProp = z
  .string()
  .describe(
    "Id of an open connection, from list_open_connections. Can be left out when only one connection is open, or only one is approved.",
  );

/**
 * Methods with this need a valid token from request-access.
 * `CliRequestContext.state` will be assigned to a connection.
 */
export const tokenProp = z
  .custom<string>((token) => typeof token === "string", {
    error: "This command needs a token.",
    params: {
      code: "NOT_APPROVED",
      hint:
        "Run `bks request-access`, approve it in Beekeeper Studio, " +
        "then pass the token it prints with --token.",
    },
  })
  .describe("Token printed by bks request-access.");

export const tabIdProp = z
  .int()
  .refine((id) => id !== 0, {
    error: (issue) => `"${issue.input}" is not a tab id.`,
    params: {
      code: "INVALID_PARAMS",
      hint: "Run `bks tab list` to see the open tabs.",
      mcpHint: "Call `list_tabs` to see the open tabs.",
    },
  })
  .describe("Id of the tab, from list_tabs.");

export const tableProp = z
  .string()
  .trim()
  .min(1, { error: "A table or view name is needed." })
  .describe("Table or view name.");

export const schemaProp = z
  .string()
  .trim()
  .min(1, { error: "A schema name is needed." })
  .describe("Schema of the entity.");

export const savedQueryIdProp = z
  .int()
  .min(1)
  .describe("Id of the saved query, from list_saved_queries.");
