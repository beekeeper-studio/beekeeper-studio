// A stand-in for the `claude` executable, for tests. It speaks just enough
// of Claude Code's headless protocol to exercise the bridge:
//
//   --version              prints a version
//   auth status            prints FAKE_CLAUDE_AUTH (JSON), exit 1 when signed out
//   auth login             prints a sign-in link, then exits
//   --print ...            reads user messages on stdin, one JSON per line:
//     "TOOL <name> <json>" calls that tool on the MCP server from --mcp-config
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

const mcp = Object.values(JSON.parse(fs.readFileSync(flag("--mcp-config"), "utf8")).mcpServers)[0];
let rpcId = 0;
let abortTool = null;

async function rpc(method, params, signal) {
  const response = await fetch(mcp.url, {
    method: "POST",
    headers: { ...mcp.headers, "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
    signal,
  });
  const body = await response.text();
  if (response.headers.get("content-type")?.includes("text/event-stream")) {
    const messages = body
      .split("\n")
      .filter((line) => line.startsWith("data: "))
      .map((line) => JSON.parse(line.slice(6)));
    return messages.find((message) => message.id === rpcId);
  }
  return JSON.parse(body);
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
  out({ type: "system", subtype: "init", model: flag("--model") ?? "claude-default", mcp_servers: [{ name: "beekeeper", status: "connected" }] });

  const tool = /^TOOL\s+(\S+)\s*(.*)$/s.exec(text.trim());
  if (tool) {
    const [, name, json] = tool;
    const input = json ? JSON.parse(json) : {};
    const toolUseId = `toolu_${messageCount + 1}`;
    streamText(`Calling ${name}.`);
    out({ type: "stream_event", event: { type: "content_block_start", index: 1, content_block: { type: "tool_use", id: toolUseId, name: `mcp__beekeeper__${name}`, input: {} } } });
    out({ type: "stream_event", event: { type: "content_block_stop", index: 1 } });
    endMessage("tool_use");
    const controller = new AbortController();
    abortTool = () => controller.abort();
    let reply;
    try {
      reply = await rpc("tools/call", { name, arguments: input, _meta: { "claudecode/toolUseId": toolUseId, progressToken: 1 } }, controller.signal);
    } catch (e) {
      abortTool = null;
      return result({ subtype: "error_during_execution", is_error: true });
    }
    abortTool = null;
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

await rpc("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "fake-claude", version: "0" } });

let queue = Promise.resolve();
readline.createInterface({ input: process.stdin }).on("line", (line) => {
  if (!line.trim()) return;
  const message = JSON.parse(line);
  if (message.type === "control_request") {
    interrupted = true;
    abortTool?.();
    out({ type: "control_response", response: { subtype: "success", request_id: message.request_id } });
    return;
  }
  if (message.type === "user") {
    queue = queue.then(() => turn(message.message.content[0].text));
  }
}).on("close", () => queue.then(() => process.exit(0)));
