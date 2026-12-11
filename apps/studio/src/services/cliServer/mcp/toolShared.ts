import type { ToolAnnotations } from "@modelcontextprotocol/server";
import { z } from "zod";

export interface McpTool {
  /** The method name registered with `this.onRequest` in `CliServer`. */
  method: string;
  name: string;
  title: string;
  description: string;
  inputSchema: z.ZodObject;
  annotations: ToolAnnotations;
}

export const READ_ONLY = { readOnlyHint: true, openWorldHint: false };

export const connectionProperty = z
  .string()
  .describe(
    "Id of an open connection, from list_open_connections. Can be left out when only one connection is open, or only one is approved.",
  )
  .optional();

export const schemaProperty = z.string().describe("Only this schema.").optional();

export const tableProperties = {
  connection: connectionProperty,
  name: z.string().min(1).describe("Table or view name."),
  schema: z.string().describe("Schema of the table or view.").optional(),
};

export const savedQueryIdProperty = z
  .int()
  .min(1)
  .describe("Id of the saved query, from list_saved_queries.");
