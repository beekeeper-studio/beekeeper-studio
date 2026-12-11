import {
  fromJsonSchema,
  type ToolAnnotations,
} from "@modelcontextprotocol/server";
import type { CliRequestContext } from "../types";

/** A JSON Schema fragment. */
export type JsonSchema = Record<string, unknown>;

export type McpTool = ReturnType<typeof simpleMcpTool>;

/** Describes a tool for `CliServer` to register. The agent gets text as it is, and anything else as JSON. */
export function simpleMcpTool({
  name,
  title,
  description,
  inputSchema,
  annotations,
  ...tool
}: {
  name: string;
  title: string;
  description: string;
  inputSchema: {
    type: "object";
    properties: Record<string, JsonSchema>;
    required: string[];
    additionalProperties: false;
  };
  annotations: ToolAnnotations;
  /** Runs as a CLI method, with its permission check and audit log. */
  handle(args: any, context: CliRequestContext): Promise<unknown>;
}) {
  return {
    ...tool,
    name,
    config: {
      title,
      description,
      inputSchema: fromJsonSchema(inputSchema),
      annotations,
    },
  };
}

export const READ_ONLY = { readOnlyHint: true, openWorldHint: false };

export const connectionProperty: JsonSchema = {
  type: "string",
  description:
    "Name or id of an open connection, from list_open_connections. Can be left out when only one connection is open, or only one is approved.",
};

export const schemaProperty: JsonSchema = {
  type: "string",
  description: "Only this schema.",
};

export const tableProperties: Record<string, JsonSchema> = {
  connection: connectionProperty,
  name: {
    type: "string",
    minLength: 1,
    description:
      "Table or view name. Also accepts schema.name when `schema` is left out.",
  },
  schema: { type: "string", description: "Schema of the table or view." },
};

export const sqlProperty: JsonSchema = { type: "string", minLength: 1 };

export const savedQueryIdProperty: JsonSchema = {
  type: "integer",
  minimum: 1,
  description: "Id of the saved query, from list_saved_queries.",
};

export interface TableArgs {
  connection?: string;
  name: string;
  schema?: string;
}

/** `schema.name` names a table in a schema, unless `schema` is given: then the dot is part of the name. */
export function tableTarget(args: TableArgs): { name: string; schema?: string } {
  if (args.schema) {
    return { name: args.name, schema: args.schema };
  }
  const parts = args.name.split(".");
  if (parts.length === 2 && parts[0] && parts[1]) {
    return { schema: parts[0], name: parts[1] };
  }
  return { name: args.name };
}
