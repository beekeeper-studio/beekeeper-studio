import {
  CliError,
  type SavedQueryResult,
  type UpdateSavedQueryParams,
} from "@/cli/protocol";
import { z } from "zod";
import { savedQueryIdProp, tokenProp } from "@/cli/params";
import globals from "@/common/globals";
import type { CliRequestContext } from "../types";
import {
  findSavedQuery,
  loadSavedQuery,
  EXCERPT_LENGTH,
} from "../helpers";
import type { McpTool } from "@beekeeperstudio/rpc";
import {
  connectionProperty,
  savedQueryIdProperty,
} from "../mcp/toolShared";

export const updateSavedQueryParamsSchema = z
  .object({
    id: savedQueryIdProperty,
    title: z
      .string()
      .trim()
      .min(1, { error: "A saved query title cannot be empty." })
      .describe("New title.")
      .optional(),
    text: z
      .string()
      .trim()
      .min(1, { error: "A saved query cannot be emptied." })
      .describe("New SQL.")
      .optional(),
  })
  .refine((params) => params.title !== undefined || params.text !== undefined, {
    error: "Nothing to update: pass a new title, new SQL, or both.",
  });

export const updateSavedQueryTool: McpTool = {
  name: "update_saved_query",
  title: "Update a saved query",
  description: "Change the title, the SQL, or both, of a saved query.",
  inputSchema: updateSavedQueryParamsSchema
    .safeExtend({ connection: connectionProperty })
    .strict(),
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
    title: "Update a saved query",
  },
};
