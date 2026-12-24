import { describe, it, expect } from "vitest";
import { ClaudeStreamParser, type ClaudeStreamEvent } from "@/services/agent/claude/claudeStream";
import type { AgentUpdate } from "@/services/agent/types";

// Lines as Claude Code 2.1.355 prints them with
// `--output-format stream-json --verbose --include-partial-messages`,
// cut down to the fields the parser reads plus a few it must ignore.
const stream = (event: unknown) => ({
  type: "stream_event",
  event,
  session_id: "s",
  parent_tool_use_id: null,
  uuid: "u",
});
const init = {
  type: "system",
  subtype: "init",
  model: "claude-sonnet-5-6",
  tools: ["mcp__beekeeper__run_query"],
  mcp_servers: [{ name: "beekeeper", status: "connected", source: "sdk" }],
};
const messageStart = stream({
  type: "message_start",
  message: {
    id: "msg_1",
    usage: { input_tokens: 25, cache_creation_input_tokens: 5, cache_read_input_tokens: 70, output_tokens: 1 },
  },
});
const textDelta = (text: string) =>
  stream({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text } });
const messageDelta = (stopReason: string) =>
  stream({ type: "message_delta", delta: { stop_reason: stopReason }, usage: { output_tokens: 12 } });
const success = { type: "result", subtype: "success", is_error: false, stop_reason: "end_turn", result: "ok" };

function run(parser: ClaudeStreamParser, lines: unknown[]): ClaudeStreamEvent[] {
  return lines.flatMap((line) => parser.push(line));
}

function updates(events: ClaudeStreamEvent[]): AgentUpdate[] {
  return events.flatMap((event) => (event.kind === "update" ? [event.update] : []));
}

describe("ClaudeStreamParser", () => {
  const create = () => new ClaudeStreamParser({ mcpServerName: "beekeeper" });

  it("turns a plain answer into text, usage and the end of the turn", () => {
    const events = run(create(), [
      init,
      { type: "system", subtype: "status", status: "requesting" },
      messageStart,
      stream({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }),
      textDelta("Hello"),
      textDelta(" there"),
      { type: "assistant", message: { model: "claude-sonnet-5-6", content: [{ type: "text", text: "Hello there" }] } },
      stream({ type: "content_block_stop", index: 0 }),
      messageDelta("end_turn"),
      stream({ type: "message_stop" }),
      success,
    ]);

    expect(events[0]).toEqual({ kind: "init", model: "claude-sonnet-5-6", toolsConnected: true });
    expect(updates(events)).toEqual([
      { kind: "agent_message_chunk", text: "Hello" },
      { kind: "agent_message_chunk", text: " there" },
      { kind: "usage_update", usage: { inputTokens: 100, cachedInputTokens: 75, outputTokens: 12 } },
      { kind: "turn_end", stopReason: "end_turn", error: undefined },
    ]);
  });

  it("reports thinking separately from the answer", () => {
    const events = run(create(), [
      messageStart,
      stream({ type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "Hmm." } }),
      stream({ type: "content_block_delta", index: 0, delta: { type: "signature_delta", signature: "c2ln" } }),
      textDelta("Done."),
    ]);
    expect(updates(events)).toEqual([
      { kind: "agent_thought_chunk", text: "Hmm." },
      { kind: "agent_message_chunk", text: "Done." },
    ]);
  });

  it("leaves tool calls to the session, which is asked for them directly", () => {
    const events = run(create(), [
      stream({
        type: "content_block_start",
        index: 1,
        content_block: { type: "tool_use", id: "toolu_1", name: "mcp__beekeeper__run_query", input: {} },
      }),
      stream({ type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: '{"query":' } }),
      {
        type: "assistant",
        message: {
          model: "claude-sonnet-5-6",
          content: [{ type: "tool_use", id: "toolu_1", name: "mcp__beekeeper__run_query", input: { query: "select 1" } }],
        },
      },
      {
        type: "control_request",
        request_id: "r1",
        request: { subtype: "mcp_message", server_name: "beekeeper", message: { jsonrpc: "2.0", id: 2, method: "tools/call" } },
      },
    ]);
    expect(events).toEqual([]);
  });

  it("separates the text of two messages in one turn", () => {
    const events = run(create(), [
      messageStart,
      textDelta("Looking."),
      messageDelta("tool_use"),
      messageStart,
      textDelta("Found"),
      textDelta(" it."),
    ]);
    expect(updates(events).filter((u) => u.kind === "agent_message_chunk")).toEqual([
      { kind: "agent_message_chunk", text: "Looking." },
      { kind: "agent_message_chunk", text: "\n\nFound" },
      { kind: "agent_message_chunk", text: " it." },
    ]);
  });

  it("reports a retry of a failed request", () => {
    const events = run(create(), [
      { type: "system", subtype: "api_retry", attempt: 2, max_retries: 10, retry_delay_ms: 1134, error_status: 429, error: "rate_limit" },
    ]);
    expect(updates(events)).toEqual([
      { kind: "retry", attempt: 2, maxRetries: 10, delayMs: 1134, error: "rate_limit", status: 429 },
    ]);
  });

  it("ends the turn with the error Claude Code reports, once", () => {
    const events = run(create(), [
      {
        type: "assistant",
        message: { model: "<synthetic>", content: [{ type: "text", text: "API Error: Request rejected (429)" }] },
      },
      { type: "result", subtype: "success", is_error: true, result: "API Error: Request rejected (429)", terminal_reason: "api_error" },
    ]);
    expect(updates(events)).toEqual([
      { kind: "turn_end", stopReason: "error", error: "API Error: Request rejected (429)" },
    ]);
  });

  it("uses the error list when there is one", () => {
    const events = run(create(), [
      { type: "result", subtype: "error_during_execution", is_error: true, errors: ["No conversation found"] },
    ]);
    expect(updates(events)).toEqual([
      { kind: "turn_end", stopReason: "error", error: "No conversation found" },
    ]);
  });

  it("shows a notice from Claude Code that is not an error", () => {
    const events = run(create(), [
      { type: "assistant", message: { model: "<synthetic>", content: [{ type: "text", text: "/clear isn't available in this environment." }] } },
      { type: "result", subtype: "success", is_error: false, result: "/clear isn't available in this environment." },
    ]);
    expect(updates(events)).toEqual([
      { kind: "agent_message_chunk", text: "/clear isn't available in this environment." },
      { kind: "turn_end", stopReason: "end_turn", error: undefined },
    ]);
  });

  it("ends an interrupted turn as cancelled, and only that turn", () => {
    const parser = create();
    parser.cancelRequested = true;
    const first = run(parser, [
      { type: "control_response", response: { subtype: "success", request_id: "r" } },
      { type: "result", subtype: "error_during_execution", is_error: true, terminal_reason: "aborted_streaming" },
    ]);
    expect(updates(first)).toEqual([{ kind: "turn_end", stopReason: "cancelled", error: undefined }]);

    expect(updates(run(parser, [success]))).toEqual([
      { kind: "turn_end", stopReason: "end_turn", error: undefined },
    ]);
  });

  it("maps the reasons a turn can stop early", () => {
    expect(updates(run(create(), [messageDelta("max_tokens"), success])).at(-1)).toMatchObject({
      stopReason: "max_tokens",
    });
    expect(updates(run(create(), [messageDelta("refusal"), success])).at(-1)).toMatchObject({
      stopReason: "refusal",
    });
    expect(
      updates(run(create(), [{ type: "result", subtype: "error_max_turns", is_error: true }])).at(-1)
    ).toMatchObject({ stopReason: "max_turn_requests" });
  });

  it("says when Claude Code did not take the tools", () => {
    const failed = run(create(), [{ ...init, mcp_servers: [{ name: "beekeeper", status: "failed" }] }]);
    expect(failed).toEqual([{ kind: "init", model: "claude-sonnet-5-6", toolsConnected: false }]);
    // A Claude Code too old to be handed tools this way does not list them.
    const missing = run(create(), [{ ...init, mcp_servers: [] }]);
    expect(missing).toEqual([{ kind: "init", model: "claude-sonnet-5-6", toolsConnected: false }]);
  });

  it("ignores lines it does not know", () => {
    const events = run(create(), [
      null,
      "text",
      [],
      { type: "tool_progress", tool_use_id: "x", elapsed_time_seconds: 30 },
      { type: "system", subtype: "thinking_tokens", estimated_tokens: 6 },
      { type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "x" }] } },
      { type: "something_new", data: 1 },
      stream({ type: "something_new" }),
      { type: "stream_event" },
    ]);
    expect(events).toEqual([]);
  });
});
