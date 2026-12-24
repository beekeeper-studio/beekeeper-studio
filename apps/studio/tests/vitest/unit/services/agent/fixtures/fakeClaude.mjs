// A stand-in for the `claude` executable, for tests. It speaks just enough
// of Claude Code's headless protocol to exercise the bridge:
//
//   --version              prints a version
//   auth status            prints FAKE_CLAUDE_AUTH (JSON), exit 1 when signed out
//   auth login             prints a sign-in link, then exits
//   --print ...            reads user messages on stdin, one JSON per line:
//     "TOOL <name> <json>" asks for that tool over stdout, the way Claude
//                          Code asks for a tool its host serves
//     "SLOW"               answers slowly, so the turn can be interrupted
//     "FAIL"               ends the turn with an error
//     "CRASH"              exits with code 3
//     anything else        is echoed back
import fs from "node:fs";
import readline from "node:readline";

const args = process.argv.slice(2);
const out = (line) => process.stdout.write(JSON.stringify(line) + "\n");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

if (args[0] === "--version") {
  console.log("9.9.9 (Claude Code)");
  process.exit(0);
}

if (args[0] === "auth" && args[1] === "status") {
  const auth = process.env.FAKE_CLAUDE_AUTH ?? '{"loggedIn":false,"authMethod":"none"}';
  console.log(auth);
  process.exit(auth.includes('"loggedIn":true') ? 0 : 1);
}

if (args[0] === "auth" && args[1] === "login") {
  console.log("Opening browser to sign in…");
  console.log("If the browser didn't open, visit:");
  console.log("https://claude.ai/oauth/authorize?code=true");
  if (process.env.FAKE_CLAUDE_LOGIN_MARKER) {
    fs.writeFileSync(process.env.FAKE_CLAUDE_LOGIN_MARKER, "signed in");
  }
  await sleep(Number(process.env.FAKE_CLAUDE_LOGIN_MS ?? 50));
  process.exit(0);
}

const flag = (name) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};

if (process.env.FAKE_CLAUDE_ARGS_FILE) {
  fs.writeFileSync(
    process.env.FAKE_CLAUDE_ARGS_FILE,
    JSON.stringify({
      args,
      cwd: process.cwd(),
      systemPrompt: fs.readFileSync(flag("--system-prompt-file"), "utf8"),
    })
  );
}

// Requests this side makes of the host, by id, until their answers arrive.
const waiting = new Map();
let rpcId = 0;
/** The tool call the host has not answered yet: stops waiting for it. */
let cancelTool = null;
/** The tool servers the host said it answers for, from its initialize request. */
let hostServers = [];
const record = { initialize: null, toolList: null };

/** Sends one tool protocol (MCP) message to the host and waits for its answer. */
function mcp(method, params, id) {
  const requestId = `req_${waiting.size}_${Math.random().toString(36).slice(2)}`;
  const message = { jsonrpc: "2.0", method, ...(params ? { params } : {}), ...(id === undefined ? {} : { id }) };
  return new Promise((resolve) => {
    waiting.set(requestId, (response) => resolve(response?.mcp_response));
    out({ type: "control_request", request_id: requestId, request: { subtype: "mcp_message", server_name: "beekeeper", message } });
  });
}

function saveRecord() {
  if (!process.env.FAKE_CLAUDE_ARGS_FILE) return;
  const file = process.env.FAKE_CLAUDE_ARGS_FILE;
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, "utf8")), ...record }));
}

async function initialize(message) {
  record.initialize = message.request;
  // An old Claude Code does not know about tools served by its host.
  hostServers = process.env.FAKE_CLAUDE_NO_HOST_TOOLS ? [] : message.request.sdkMcpServers ?? [];
  out({ type: "control_response", response: { subtype: "success", request_id: message.request_id, response: { commands: [] } } });
  if (hostServers.includes("beekeeper")) {
    await mcp("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "fake-claude", version: "0" } }, ++rpcId);
    await mcp("notifications/initialized");
    record.toolList = (await mcp("tools/list", {}, ++rpcId)).result;
  }
  saveRecord();
}

let messageCount = 0;
function streamText(text) {
  const id = `msg_${++messageCount}`;
  out({ type: "stream_event", event: { type: "message_start", message: { id, usage: { input_tokens: 10, cache_read_input_tokens: 5, cache_creation_input_tokens: 0 } } } });
  out({ type: "stream_event", event: { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } } });
  out({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } } });
  out({ type: "stream_event", event: { type: "content_block_stop", index: 0 } });
  return id;
}
function endMessage(stopReason) {
  out({ type: "stream_event", event: { type: "message_delta", delta: { stop_reason: stopReason }, usage: { output_tokens: 7 } } });
  out({ type: "stream_event", event: { type: "message_stop" } });
}
const result = (extra = {}) => out({ type: "result", subtype: "success", is_error: false, ...extra });

let interrupted = false;

async function turn(text) {
  interrupted = false;
  out({ type: "system", subtype: "init", model: flag("--model") ?? "claude-default", mcp_servers: hostServers.map((name) => ({ name, status: "connected", source: "sdk" })) });

  const tool = /^TOOL\s+(\S+)\s*(.*)$/s.exec(text.trim());
  if (tool) {
    const [, name, json] = tool;
    const input = json ? JSON.parse(json) : {};
    const toolUseId = `toolu_${messageCount + 1}`;
    streamText(`Calling ${name}.`);
    out({ type: "stream_event", event: { type: "content_block_start", index: 1, content_block: { type: "tool_use", id: toolUseId, name: `mcp__beekeeper__${name}`, input: {} } } });
    out({ type: "stream_event", event: { type: "content_block_stop", index: 1 } });
    endMessage("tool_use");
    out({ type: "assistant", message: { model: "claude", content: [{ type: "tool_use", id: toolUseId, name: `mcp__beekeeper__${name}`, input }] } });
    const id = ++rpcId;
    const meta = process.env.FAKE_CLAUDE_NO_TOOL_USE_ID ? {} : { "claudecode/toolUseId": toolUseId, progressToken: 1 };
    const reply = await Promise.race([
      mcp("tools/call", { name, arguments: input, _meta: meta }, id),
      new Promise((resolve) => {
        cancelTool = () => resolve(null);
      }),
    ]);
    cancelTool = null;
    if (!reply) {
      // Given up on: say so, and do not wait for an answer.
      await mcp("notifications/cancelled", { requestId: id, reason: "AbortError: remote-cancel" });
      return result({ subtype: "error_during_execution", is_error: true });
    }
    const said = reply.error ? `error ${reply.error.message}` : `${reply.result.isError ? "error" : "ok"} ${reply.result.content[0].text}`;
    streamText(`Tool said: ${said}`);
    endMessage("end_turn");
    return result();
  }

  if (text.trim() === "SLOW") {
    for (let i = 0; i < 100 && !interrupted; i++) {
      streamText(`chunk${i} `);
      await sleep(20);
    }
    endMessage("end_turn");
    return result(interrupted ? { subtype: "error_during_execution", is_error: true } : {});
  }

  if (text.trim() === "FAIL") {
    out({ type: "assistant", message: { model: "<synthetic>", content: [{ type: "text", text: "API Error: usage limit reached" }] } });
    return result({ is_error: true, result: "API Error: usage limit reached" });
  }

  if (text.trim() === "CRASH") {
    process.stderr.write("something broke\n");
    process.exit(3);
  }

  streamText(`echo: ${text}`);
  endMessage("end_turn");
  result();
}

let queue = Promise.resolve();
readline.createInterface({ input: process.stdin }).on("line", (line) => {
  if (!line.trim()) return;
  const message = JSON.parse(line);
  if (message.type === "control_response") {
    const answer = waiting.get(message.response.request_id);
    waiting.delete(message.response.request_id);
    answer?.(message.response.response);
    return;
  }
  if (message.type === "control_request" && message.request.subtype === "initialize") {
    // Turns wait for the tools, as they do in Claude Code.
    queue = queue.then(() => initialize(message));
    return;
  }
  if (message.type === "control_request") {
    interrupted = true;
    cancelTool?.();
    out({ type: "control_response", response: { subtype: "success", request_id: message.request_id } });
    return;
  }
  if (message.type === "user") {
    queue = queue.then(() => turn(message.message.content[0].text));
  }
}).on("close", () => queue.then(() => process.exit(0)));
