import {
  CancelError,
  CliError,
  ErrorPayload,
  isCliError,
  isConnectError,
} from "@beekeeperstudio/rpc";
import type { CallToolResult } from "@modelcontextprotocol/server";
import { formatErrorPayload } from "@/cli/helpers";

/** The `bks` commands the app's hints name, and the tool that does the same over MCP. */
const TOOLS_FOR_COMMANDS: Record<string, string> = {
  "request-access": "request_access",
  "saved-queries list": "list_saved_queries",
  entities: "list_entities",
};

/**
 * The app writes its hints for someone typing `bks` commands. Rewrites the
 * parts that name commands or flags so they name tools and arguments instead.
 */
export function rewriteForMcp(text: string): string {
  return text
    .replace(
      /\b([Rr])un `bks ([a-z-]+(?: [a-z-]+)?)`/g,
      (match, r: string, command: string) => {
        const tool = TOOLS_FOR_COMMANDS[command];
        if (!tool) {
          return match;
        }
        return `${r === "R" ? "Call" : "call"} \`${tool}\``;
      },
    )
    .replace(/--schema(?: <schema>)?/g, "`schema`")
    .replace(/--connection/g, "`connection`")
    .replace(/\b([Rr])un the command again/g, (_match, r: string) =>
      r === "R" ? "Call the tool again" : "call the tool again",
    );
}

function notRunning(socketPath: string): ErrorPayload {
  return {
    code: "NOT_RUNNING",
    message: "Beekeeper Studio is not running (or is still starting up).",
    hint:
      `Nothing is listening on ${socketPath}. Ask the user to start Beekeeper Studio ` +
      "and connect to a database, then call the tool again.",
  };
}

/** What a failed tool call tells the model: the code, the message and what to do about it. */
export function describeError(error: unknown, socketPath: string): string {
  if (isCliError(error)) {
    const payload = error.toPayload();
    if (payload.hint) {
      payload.hint = rewriteForMcp(payload.hint);
    }
    return formatErrorPayload(payload);
  }
  if (isConnectError(error)) {
    return formatErrorPayload(notRunning(socketPath));
  }
  if (error instanceof CancelError) {
    return "Error (CANCELLED): The request was cancelled.";
  }
  const message = (error as Error)?.message ?? String(error);
  return formatErrorPayload({ code: "INTERNAL", message });
}

export function errorResult(error: unknown, socketPath: string): CallToolResult {
  return {
    isError: true,
    content: [{ type: "text", text: describeError(error, socketPath) }],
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
