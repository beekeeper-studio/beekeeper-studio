import type { AgentStopReason, AgentUpdate, AgentUsage } from "../types";

/** What the parser tells the session, on top of the updates it forwards. */
export type ClaudeStreamEvent =
  | { kind: "update"; update: AgentUpdate }
  /** The start of a turn. `toolsConnected` is false when the tool server failed. */
  | { kind: "init"; model?: string; toolsConnected: boolean }
  /** A tool call has appeared in the answer. Its request follows over MCP. */
  | { kind: "tool_use_seen"; toolCallId: string }
  | { kind: "interrupt_acknowledged" };

interface Options {
  /** The name the tool server was registered under. */
  mcpServerName: string;
}

/**
 * Turns the lines Claude Code prints in `--output-format stream-json` mode
 * into bridge updates. It only reads the output, and ignores every line it
 * does not know, so a newer Claude Code can add line types freely.
 *
 * Checked against Claude Code 2.1.355.
 */
export class ClaudeStreamParser {
  /** Set by the session when it asks Claude Code to stop the turn. */
  cancelRequested = false;

  private inputTokens: number | undefined;
  private cachedInputTokens: number | undefined;
  private stopReason: string | undefined;
  /** Text from messages Claude Code writes itself (errors, notices). */
  private syntheticText = "";
  /** True once the turn has produced answer text. */
  private wroteText = false;
  /** True when the next answer text starts a new message of the same turn. */
  private needsBreak = false;

  constructor(private readonly options: Options) {}

  push(line: unknown): ClaudeStreamEvent[] {
    if (!isObject(line)) return [];

    switch (line.type) {
      case "system":
        return this.system(line);
      case "stream_event":
        return isObject(line.event) ? this.streamEvent(line.event) : [];
      case "assistant":
        return this.assistant(line);
      case "result":
        return this.result(line);
      case "control_response":
        return [{ kind: "interrupt_acknowledged" }];
      default:
        return [];
    }
  }

  private system(line: Record<string, any>): ClaudeStreamEvent[] {
    if (line.subtype === "init") {
      const server = asArray(line.mcp_servers)
        .filter(isObject)
        .find((s) => s.name === this.options.mcpServerName);
      return [
        {
          kind: "init",
          model: typeof line.model === "string" ? line.model : undefined,
          // "pending" still connects before the first tool call.
          toolsConnected: !server || server.status !== "failed",
        },
      ];
    }

    if (line.subtype === "api_retry") {
      return [
        update({
          kind: "retry",
          attempt: Number(line.attempt) || 1,
          maxRetries: Number(line.max_retries) || 1,
          delayMs: Number(line.retry_delay_ms) || 0,
          error: typeof line.error === "string" ? line.error : "unknown",
          status:
            typeof line.error_status === "number" ? line.error_status : undefined,
        }),
      ];
    }

    return [];
  }

  private streamEvent(event: Record<string, any>): ClaudeStreamEvent[] {
    switch (event.type) {
      case "message_start": {
        const usage = event.message?.usage;
        if (isObject(usage)) {
          this.cachedInputTokens =
            num(usage.cache_read_input_tokens) +
            num(usage.cache_creation_input_tokens);
          this.inputTokens = num(usage.input_tokens) + this.cachedInputTokens;
        }
        this.needsBreak = this.wroteText;
        return [];
      }

      case "content_block_start": {
        const block = event.content_block;
        if (isObject(block) && block.type === "tool_use" && typeof block.id === "string") {
          return [{ kind: "tool_use_seen", toolCallId: block.id }];
        }
        return [];
      }

      case "content_block_delta": {
        const delta = event.delta;
        if (!isObject(delta)) return [];
        if (delta.type === "text_delta" && typeof delta.text === "string") {
          const text = (this.needsBreak ? "\n\n" : "") + delta.text;
          this.needsBreak = false;
          this.wroteText = true;
          return [update({ kind: "agent_message_chunk", text })];
        }
        if (delta.type === "thinking_delta" && typeof delta.thinking === "string") {
          return [update({ kind: "agent_thought_chunk", text: delta.thinking })];
        }
        return [];
      }

      case "message_delta": {
        if (typeof event.delta?.stop_reason === "string") {
          this.stopReason = event.delta.stop_reason;
        }
        const usage: AgentUsage = {
          inputTokens: this.inputTokens,
          cachedInputTokens: this.cachedInputTokens,
          outputTokens: isObject(event.usage)
            ? num(event.usage.output_tokens)
            : undefined,
        };
        return [update({ kind: "usage_update", usage })];
      }

      default:
        return [];
    }
  }

  private assistant(line: Record<string, any>): ClaudeStreamEvent[] {
    const message = line.message;
    if (!isObject(message)) return [];

    const events: ClaudeStreamEvent[] = [];
    for (const block of asArray(message.content)) {
      if (!isObject(block)) continue;
      // Also reported by the stream, but this line cannot be missed.
      if (block.type === "tool_use" && typeof block.id === "string") {
        events.push({ kind: "tool_use_seen", toolCallId: block.id });
      }
      // Claude Code's own words (an API error, a notice). They are not part
      // of the stream, and whether they are an error shows on the result.
      if (
        message.model === "<synthetic>" &&
        block.type === "text" &&
        typeof block.text === "string"
      ) {
        this.syntheticText += block.text;
      }
    }
    return events;
  }

  private result(line: Record<string, any>): ClaudeStreamEvent[] {
    const events: ClaudeStreamEvent[] = [];
    const synthetic = this.syntheticText;
    let stopReason: AgentStopReason = "end_turn";
    let error: string | undefined;

    if (this.cancelRequested) {
      stopReason = "cancelled";
    } else if (line.is_error) {
      stopReason = line.subtype === "error_max_turns" ? "max_turn_requests" : "error";
      const errors = asArray(line.errors).filter((e) => typeof e === "string");
      error =
        errors.join("\n") ||
        (typeof line.result === "string" && line.result) ||
        synthetic ||
        `Claude Code reported an error (${line.subtype ?? "unknown"})`;
    } else {
      if (synthetic) {
        events.push(update({ kind: "agent_message_chunk", text: synthetic }));
      }
      if (this.stopReason === "max_tokens") stopReason = "max_tokens";
      if (this.stopReason === "refusal") stopReason = "refusal";
    }

    events.push(update({ kind: "turn_end", stopReason, error }));

    this.cancelRequested = false;
    this.stopReason = undefined;
    this.syntheticText = "";
    this.wroteText = false;
    this.needsBreak = false;
    return events;
  }
}

function update(update: AgentUpdate): ClaudeStreamEvent {
  return { kind: "update", update };
}

function isObject(value: unknown): value is Record<string, any> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function num(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}
