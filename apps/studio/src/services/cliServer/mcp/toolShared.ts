import { z } from "zod";

export const READ_ONLY = { readOnlyHint: true, openWorldHint: false };

export const connectionProperty = z
  .string()
  .describe(
    "Id of an open connection, from list_open_connections. Can be left out when only one connection is open, or only one is approved.",
  )
  .optional();

export const schemaProperty = z.string().describe("Only this schema.").optional();

const notASavedQueryId = (issue: { input: unknown }) =>
  `"${issue.input}" is not a saved query id.`;

export const savedQueryIdProperty = z
  .int({ error: notASavedQueryId })
  .min(1, { error: notASavedQueryId })
  .describe("Id of the saved query, from list_saved_queries.");
