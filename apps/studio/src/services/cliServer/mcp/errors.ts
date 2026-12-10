import {
  CancelError,
  CliError,
  isCliError,
  type ErrorPayload,
  type OpenConnection,
} from "@beekeeperstudio/rpc";

/** A tool result's content block. The MCP wire shape, built by hand (no SDK). */
export interface ToolResult {
  content: { type: "text"; text: string }[];
  isError?: boolean;
}

/** The `bks` commands the app's hints name, and the tool that does the same. */
const TOOLS_FOR_COMMANDS: Record<string, string> = {
  "request-access": "request_access",
  "saved-queries list": "list_saved_queries",
  connections: "list_open_connections",
  tables: "list_tables",
  views: "list_views",
};

function toolFor(command: string): string | undefined {
  return TOOLS_FOR_COMMANDS[command];
}

/**
 * The app writes its hints for someone typing `bks` commands. Rewrites the
 * parts that name commands or flags so they name tools and arguments instead.
 */
export function rewriteForMcp(text: string): string {
  return text
    .replace(
      /\b([Rr])un `bks ([a-z-]+(?: [a-z-]+)?)`/g,
      (match, r: string, command: string) => {
        const tool = toolFor(command);
        if (!tool) {
          return match;
        }
        return `${r === "R" ? "Call" : "call"} \`${tool}\``;
      },
    )
    .replace(/`bks ([a-z-]+(?: [a-z-]+)?)`/g, (match, command: string) => {
      const tool = toolFor(command);
      return tool ? `\`${tool}\`` : match;
    })
    .replace(/--schema(?: <schema>)?/g, "`schema`")
    .replace(/--connection/g, "`connection`")
    .replace(/\b([Rr])un the command again/g, (_match, r: string) =>
      r === "R" ? "Call the tool again" : "call the tool again",
    );
}

/** What the database said about a failed query, when the driver reported more than a message. */
function queryFailureDetails(details: unknown): string[] {
  const { detail, hint, position } = (details ?? {}) as Record<string, unknown>;
  const lines: string[] = [];
  if (detail) {
    lines.push(`Detail: ${detail}`);
  }
  if (hint) {
    lines.push(`Database hint: ${hint}`);
  }
  if (position) {
    lines.push(`Position: ${position}`);
  }
  return lines;
}

export function formatErrorPayload(error: ErrorPayload): string {
  const lines = [`Error (${error.code}): ${error.message}`];
  if (error.code === "QUERY_FAILED") {
    lines.push(...queryFailureDetails(error.details));
  }
  if (error.hint) {
    lines.push(error.hint);
  }
  const connections = (error.details as { connections?: OpenConnection[] })
    ?.connections;
  if (Array.isArray(connections) && connections.length > 0) {
    lines.push("Open connections:");
    for (const c of connections) {
      const readOnly = c.readOnlyMode ? " (read only)" : "";
      lines.push(`  - ${c.name} [${c.connectionType}] id=${c.id}${readOnly}`);
    }
  }
  return lines.join("\n");
}

/** What a failed tool call tells the model: the code, the message and what to do about it. */
export function describeError(error: unknown): string {
  if (isCliError(error)) {
    return formatErrorPayload({
      code: error.code,
      message: error.message,
      hint: error.hint ? rewriteForMcp(error.hint) : undefined,
      details: error.details,
    });
  }
  if (error instanceof CancelError) {
    return "Error (CANCELLED): The request was cancelled.";
  }
  const message = (error as Error)?.message ?? String(error);
  return formatErrorPayload({ code: "INTERNAL", message });
}

export function errorResult(error: unknown): ToolResult {
  return {
    isError: true,
    content: [{ type: "text", text: describeError(error) }],
  };
}

/** A CliError raised by the MCP server itself, before or instead of asking the app. */
export function mcpError(
  code: CliError["code"],
  message: string,
  hint?: string,
  details?: unknown,
): CliError {
  return new CliError(code, message, { hint, details });
}
