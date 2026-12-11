import type { CallToolResult } from "@modelcontextprotocol/server";
import {
  CancelError,
  CliError,
  isCliError,
  type ErrorPayload,
  type OpenConnection,
} from "@beekeeperstudio/rpc";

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
      hint: error.mcpHint ?? error.hint,
      details: error.details,
    });
  }
  if (error instanceof CancelError) {
    return "Error (CANCELLED): The request was cancelled.";
  }
  const message = (error as Error)?.message ?? String(error);
  return formatErrorPayload({ code: "INTERNAL", message });
}

export function errorResult(error: unknown): CallToolResult {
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
