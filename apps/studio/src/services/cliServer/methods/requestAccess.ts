import {
  type McpTool,
  READ_ONLY,
  connectionProperty,
} from "../mcp/toolShared";

export const requestAccessTool: McpTool = {
  name: "request_access",
  title: "Request access",
  description:
    "Ask the user to approve access to a connection. Other tools ask on their own the first time; use this to ask ahead of time, or to ask again after the user denied or revoked access.",
  inputSchema: {
    type: "object",
    properties: { connection: connectionProperty },
    required: [],
    additionalProperties: false,
  },
  annotations: { ...READ_ONLY, idempotentHint: true, title: "Request access" },
  async run(session, args, context) {
    const grant = await session.access(args.connection, context, {
      explicit: true,
    });
    return [
      `Access to "${grant.connection.name}" (${grant.connection.connectionType}) is approved.`,
      "The user chose what this client may read and run. Calls outside that fail with NOT_PERMITTED.",
    ].join("\n");
  },
};
