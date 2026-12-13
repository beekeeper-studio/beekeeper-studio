import { z } from "zod";

export const READ_ONLY = { readOnlyHint: true, openWorldHint: false };

export const connectionProp = z
  .string()
  .describe(
    "Id of an open connection, from list_open_connections. Can be left out when only one connection is open, or only one is approved.",
  )
  .optional();

export const schemaProp = z.string().describe("Only this schema.").optional();

const notASavedQueryId = (issue: { input: unknown }) =>
  `"${issue.input}" is not a saved query id.`;

export const savedQueryIdProp = z
  .int({ error: notASavedQueryId })
  .min(1, { error: notASavedQueryId })
  .describe("Id of the saved query, from list_saved_queries.");

const notATabId = (issue: { input: unknown }) =>
  `"${issue.input}" is not a tab id.`;

export const tabIdProp = z
  .int({ error: notATabId })
  .refine((id) => id !== 0, { error: notATabId })
  .describe("Id of the tab, from list_tabs.");
