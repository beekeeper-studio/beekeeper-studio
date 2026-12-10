import { METHODS, isRequest } from "@beekeeperstudio/rpc";
import type { JSONRPCRequest } from "json-rpc-2.0";
import { mcpError, errorResult, type ToolResult } from "./errors";
import { MCP_TOOLS, MCP_TOOLS_BY_NAME, type McpTool } from "./tools";
import type { CallContext, McpSession } from "./session";

/**
 * Whether a connection's first message is from an MCP client, rather than a
 * `bks` command. `bks` uses the methods in METHODS; an MCP client opens with a
 * request for anything else (initialize on the 2025 revisions, server/discover
 * or any request on 2026-07-28). Used as SocketServerPort's persistent matcher.
 */
export function isMcpRequest(message: JSONRPCRequest): boolean {
  return (
    isRequest(message) && !(METHODS as readonly string[]).includes(message.method)
  );
}

/**
 * The JSON-RPC methods that are the MCP protocol itself, not CLI methods. The
 * CLI server skips its token, permission and audit hooks for these; the real
 * CLI call that tools/call makes carries the token and is audited on its own.
 */
export const MCP_PROTOCOL_METHODS: ReadonlySet<string> = new Set([
  "initialize",
  "server/discover",
  "tools/list",
  "tools/call",
  "ping",
]);

/** The MCP protocol revisions the app speaks, newest first. */
export const SUPPORTED_PROTOCOL_VERSIONS = [
  "2025-11-25",
  "2025-06-18",
  "2025-03-26",
  "2024-11-05",
  "2024-10-07",
] as const;

const LATEST_PROTOCOL_VERSION = SUPPORTED_PROTOCOL_VERSIONS[0];

const INSTRUCTIONS = [
  "These tools work with the database connections that are open in the Beekeeper Studio desktop app.",
  "The first call for a connection asks the user to approve access in the app. If a tool reports APPROVAL_PENDING, ask the user to answer the request in Beekeeper Studio, then call the tool again.",
  "The user chooses what this client may read and run. A call outside that fails with NOT_PERMITTED; don't retry it.",
  "With several connections open, pass `connection` with a name or id from list_open_connections.",
  "Some calls wait for the user to confirm them in the app, so they can take a while.",
].join("\n");

const CAPABILITIES = { tools: {} };

function serverInfo(version: string) {
  return { name: "beekeeper-studio", title: "Beekeeper Studio", version };
}

interface Implementation {
  name?: string;
  title?: string;
  version?: string;
}

interface InitializeParams {
  protocolVersion?: string;
  clientInfo?: Implementation;
}

/** The revision to speak: the client's when the app supports it, else the app's newest. */
function negotiateVersion(requested: string | undefined): string {
  if (
    typeof requested === "string" &&
    (SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(requested)
  ) {
    return requested;
  }
  return LATEST_PROTOCOL_VERSION;
}

/** Answers initialize: records who the client is, and reports the app's capabilities. */
export function initializeResult(
  params: InitializeParams,
  session: McpSession,
  appVersion: string,
) {
  const info = params?.clientInfo;
  session.setClientName(info?.title || info?.name);
  return {
    protocolVersion: negotiateVersion(params?.protocolVersion),
    capabilities: CAPABILITIES,
    serverInfo: serverInfo(appVersion),
    instructions: INSTRUCTIONS,
  };
}

/** Answers server/discover (protocol revision 2026-07-28), advertising the app's revisions. */
export function discoverResult() {
  return {
    supportedVersions: [...SUPPORTED_PROTOCOL_VERSIONS],
    capabilities: CAPABILITIES,
    instructions: INSTRUCTIONS,
  };
}

/** The tools, in the shape tools/list returns. */
export function listToolsResult() {
  return {
    tools: MCP_TOOLS.map((tool) => ({
      name: tool.name,
      title: tool.title,
      description: tool.description,
      inputSchema: tool.inputSchema,
      annotations: tool.annotations,
    })),
  };
}

/** Checks the arguments against the tool's schema before the app is asked to do anything. */
function validateArgs(tool: McpTool, args: unknown): Record<string, unknown> {
  if (args === undefined || args === null) {
    args = {};
  }
  if (typeof args !== "object" || Array.isArray(args)) {
    throw mcpError("USAGE", `Arguments for ${tool.name} must be an object.`);
  }
  const record = args as Record<string, unknown>;
  for (const key of tool.inputSchema.required) {
    if (record[key] === undefined || record[key] === null) {
      throw mcpError("USAGE", `\`${key}\` is required.`);
    }
  }
  for (const [key, value] of Object.entries(record)) {
    if (value === undefined) {
      continue;
    }
    const property = tool.inputSchema.properties[key];
    if (!property) {
      throw mcpError("USAGE", `${tool.name} has no argument \`${key}\`.`);
    }
    const type = property.type;
    if (type === "string" && typeof value !== "string") {
      throw mcpError("USAGE", `\`${key}\` must be a string.`);
    }
    if (
      type === "integer" &&
      (typeof value !== "number" || !Number.isInteger(value))
    ) {
      throw mcpError("USAGE", `\`${key}\` must be an integer.`);
    }
  }
  return record;
}

interface CallToolParams {
  name?: string;
  arguments?: unknown;
}

/** Answers tools/call: runs the tool through the session, which holds the token. */
export async function callToolResult(
  session: McpSession,
  params: CallToolParams,
  signal: AbortSignal | undefined,
): Promise<ToolResult> {
  const tool = params?.name ? MCP_TOOLS_BY_NAME.get(params.name) : undefined;
  if (!tool) {
    return errorResult(
      mcpError(
        "NOT_FOUND",
        `No tool named "${params?.name}".`,
        "Call tools/list to see the tools.",
      ),
    );
  }
  const context: CallContext = {
    signal,
    clientName: () => session.clientName,
  };
  try {
    const args = validateArgs(tool, params.arguments);
    const text = await tool.run(session, args, context);
    return { content: [{ type: "text", text }] };
  } catch (error) {
    return errorResult(error);
  }
}
