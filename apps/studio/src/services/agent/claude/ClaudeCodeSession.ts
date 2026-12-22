import fs from "fs";
import path from "path";
import crypto from "crypto";
import { spawn, type ChildProcess, type SpawnOptions } from "child_process";
import rawLog from "@bksLogger";
import type {
  AgentSession,
  AgentStartOptions,
  AgentToolResult,
  AgentUpdate,
  AgentUpdateListener,
} from "../types";
import { ClaudeStreamParser } from "./claudeStream";

const log = rawLog.scope("ClaudeCodeSession");

/** Tools reach Claude Code as `mcp__<this>__<tool>`. */
export const MCP_SERVER_NAME = "beekeeper";
/** MCP revisions whose tool calls look the same here. */
const MCP_PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
/**
 * How long a tool call may wait, which is mostly a person deciding whether
 * to approve a query. Set here so that a limit the person gave their other
 * tool servers (MCP_TOOL_TIMEOUT) does not apply to this one.
 */
const TOOL_CALL_TIMEOUT_MS = 24 * 60 * 60_000;
const FALLBACK_SYSTEM_PROMPT = "You help the user work with their database.";
/** Chunks of text are gathered for this long before they are forwarded. */
const CHUNK_FLUSH_MS = 40;
/** How long Claude Code gets to act on an interrupt before it is stopped. */
const INTERRUPT_TIMEOUT_MS = 10_000;
/** Claude Code exits by itself when its input closes. After this, it is made to. */
const STOP_GRACE_MS = 2000;
const STDERR_TAIL_BYTES = 4000;

export interface ClaudeCodeSessionOptions {
  id: string;
  executable: string;
  /** A private directory for this session. Created here, removed on stop. */
  directory: string;
  start: AgentStartOptions;
  onUpdate: AgentUpdateListener;
  env?: NodeJS.ProcessEnv;
  /** For tests. */
  spawnProcess?: (command: string, args: string[], options: SpawnOptions) => ChildProcess;
}

/** A tool call Claude Code is waiting on, by the id the client knows it by. */
interface PendingToolCall {
  /** The control request that carried the call, which the answer names. */
  controlRequestId: string;
  /** The id of the call in the tool protocol (JSON-RPC). */
  rpcId: string | number;
}

interface JsonRpcMessage {
  id?: string | number | null;
  method?: string;
  params?: Record<string, any>;
}

/**
 * One conversation with the person's own Claude Code, run headless. The
 * process keeps the conversation in memory: nothing is written to Claude
 * Code's session history, and its built-in tools (shell, files, web) are
 * off. The only tools it has are the ones the client offers.
 *
 * Everything travels over the process's own input and output, tool calls
 * included: Claude Code writes the call it wants, and its result is written
 * back. Tools go the way the Claude Agent SDK passes its in-process tools,
 * as tool protocol (MCP) messages inside control requests. Nothing listens
 * on a port or a socket.
 *
 * Checked against Claude Code 2.1.0, 2.1.100 and 2.1.356.
 */
export class ClaudeCodeSession implements AgentSession {
  readonly id: string;

  private child: ChildProcess | null = null;
  private readonly parser = new ClaudeStreamParser({ mcpServerName: MCP_SERVER_NAME });
  private readonly pendingToolCalls = new Map<string, PendingToolCall>();
  private stdoutBuffer = "";
  private stderrTail = "";
  private turnActive = false;
  private ended = false;
  private stopping: Promise<void> | null = null;
  private chunk: { kind: "agent_message_chunk" | "agent_thought_chunk"; text: string } | null = null;
  private chunkTimer: NodeJS.Timeout | null = null;
  private interruptTimer: NodeJS.Timeout | null = null;

  constructor(private readonly options: ClaudeCodeSessionOptions) {
    this.id = options.id;
  }

  /** The command line, without the executable. Exposed for tests. */
  static buildArgs(files: { systemPrompt: string }, model?: string): string[] {
    const args = [
      "--print",
      "--input-format", "stream-json",
      "--output-format", "stream-json",
      "--verbose",
      "--include-partial-messages",
      "--system-prompt-file", files.systemPrompt,
      // No shell, file or web tools.
      "--tools", "",
      // No tool servers the person has configured, only the tools this
      // session offers over the pipe.
      "--strict-mcp-config",
      "--allowedTools", `mcp__${MCP_SERVER_NAME}__*`,
      // The person's own settings still apply (how they sign in, their
      // organization's policy). Settings of a project or directory do not.
      "--setting-sources", "user",
      "--disable-slash-commands",
      "--no-session-persistence",
    ];
    // An alias such as "sonnet". "default" leaves the choice to Claude Code.
    if (model && model !== "default") {
      if (!/^[A-Za-z0-9][A-Za-z0-9._:[\]-]*$/.test(model)) {
        throw new Error(`Invalid model name: ${model}`);
      }
      args.push("--model", model);
    }
    return args;
  }

  async start(): Promise<void> {
    const { directory, start, executable } = this.options;
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });

    // A file, because a prompt is too long and too free in form for a
    // command line. It could go in the initialize request below instead, but
    // Claude Code 2.1.0 and 2.1.100 ignore a prompt sent there and run with
    // their own, so the file stays until those releases no longer matter.
    const systemPromptFile = path.join(directory, "system-prompt.txt");
    fs.writeFileSync(systemPromptFile, start.systemPrompt?.trim() || FALLBACK_SYSTEM_PROMPT, {
      mode: 0o600,
    });

    const args = ClaudeCodeSession.buildArgs({ systemPrompt: systemPromptFile }, start.model);

    const child = spawnClaude(executable, args, {
      cwd: directory,
      env: this.options.env ?? process.env,
      spawnProcess: this.options.spawnProcess,
    });
    this.child = child;

    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (data: string) => this.onStdout(data));
    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (data: string) => {
      this.stderrTail = (this.stderrTail + data).slice(-STDERR_TAIL_BYTES);
    });
    child.stdin?.on("error", (e) => log.debug("stdin error", e.message));
    child.on("error", (e) => this.onExit(null, e));
    child.on("exit", (code) => this.onExit(code));

    // Tells Claude Code that the tools named "beekeeper" are answered on
    // this side of the pipe. It asks for them with "mcp_message" requests.
    this.write({
      type: "control_request",
      request_id: crypto.randomUUID(),
      request: {
        subtype: "initialize",
        sdkMcpServers: [MCP_SERVER_NAME],
        sdkMcpServerConfigs: { [MCP_SERVER_NAME]: { timeout: TOOL_CALL_TIMEOUT_MS } },
      },
    });
  }

  prompt(text: string): void {
    if (this.ended) throw new Error("The agent session has ended.");
    this.turnActive = true;
    this.write({
      type: "user",
      message: {
        role: "user",
        // A leading "/" would be read as a Claude Code command.
        content: [{ type: "text", text: text.startsWith("/") ? ` ${text}` : text }],
      },
    });
  }

  cancel(): void {
    if (this.ended || !this.turnActive) return;
    this.parser.cancelRequested = true;
    this.write({
      type: "control_request",
      request_id: crypto.randomUUID(),
      request: { subtype: "interrupt" },
    });
    if (!this.interruptTimer) {
      this.interruptTimer = setTimeout(() => {
        log.warn("Claude Code did not act on the interrupt, stopping it");
        this.stop();
      }, INTERRUPT_TIMEOUT_MS);
    }
  }

  resolveToolCall(toolCallId: string, result: AgentToolResult): void {
    const pending = this.pendingToolCalls.get(toolCallId);
    if (!pending) {
      throw new Error(`No tool call is waiting with id ${toolCallId}.`);
    }
    this.pendingToolCalls.delete(toolCallId);
    this.answerMcp(pending.controlRequestId, {
      jsonrpc: "2.0",
      id: pending.rpcId,
      result: {
        content: [{ type: "text", text: result.content }],
        isError: !!result.isError,
      },
    });
  }

  stop(): Promise<void> {
    if (!this.stopping) {
      this.stopping = this.stopProcess().then(() => this.end());
    }
    return this.stopping;
  }

  private async stopProcess(): Promise<void> {
    const child = this.child;
    this.cleanUp();
    if (!child || child.exitCode !== null || child.signalCode !== null) {
      return;
    }
    await new Promise<void>((resolve) => {
      const terminate = setTimeout(() => killTree(child), STOP_GRACE_MS);
      const kill = setTimeout(() => child.kill("SIGKILL"), STOP_GRACE_MS * 2);
      child.once("exit", () => {
        clearTimeout(terminate);
        clearTimeout(kill);
        resolve();
      });
      child.stdin?.end();
    });
  }

  private write(message: unknown) {
    this.child?.stdin?.write(JSON.stringify(message) + "\n");
  }

  private onStdout(data: string) {
    this.stdoutBuffer += data;
    let newline: number;
    while ((newline = this.stdoutBuffer.indexOf("\n")) >= 0) {
      const line = this.stdoutBuffer.slice(0, newline).trim();
      this.stdoutBuffer = this.stdoutBuffer.slice(newline + 1);
      if (!line) continue;
      let parsed: unknown;
      try {
        parsed = JSON.parse(line);
      } catch {
        log.debug("Ignoring a line that is not JSON");
        continue;
      }
      this.onLine(parsed);
    }
  }

  private onLine(line: unknown) {
    if (isControlRequest(line)) {
      this.onControlRequest(line.request_id, line.request);
      return;
    }
    for (const event of this.parser.push(line)) {
      switch (event.kind) {
        case "init":
          if (!event.toolsConnected) {
            this.emit({
              kind: "turn_end",
              stopReason: "error",
              error: "Claude Code could not connect to the database tools.",
            });
            this.stop();
            return;
          }
          break;
        case "update":
          if (event.update.kind === "turn_end") {
            this.turnActive = false;
            this.clearInterruptTimer();
          }
          this.emit(event.update);
          break;
      }
    }
  }

  /** Claude Code asks this side for something. Here, that is only ever a tool. */
  private onControlRequest(requestId: string, request: Record<string, any>) {
    if (request.subtype !== "mcp_message" || request.server_name !== MCP_SERVER_NAME) {
      this.write({
        type: "control_response",
        response: {
          subtype: "error",
          request_id: requestId,
          error: `Not supported: ${String(request.subtype)}`,
        },
      });
      return;
    }

    const message: JsonRpcMessage = isObject(request.message) ? request.message : {};
    const id = message.id;

    // A notification, which has no answer of its own.
    if (id === undefined || id === null) {
      if (message.method === "notifications/cancelled") {
        this.onToolCallCancelled(message.params?.requestId);
      }
      this.answerMcp(requestId, { jsonrpc: "2.0", id: 0, result: {} });
      return;
    }

    const answer = (result: unknown) => this.answerMcp(requestId, { jsonrpc: "2.0", id, result });
    const refuse = (code: number, text: string) =>
      this.answerMcp(requestId, { jsonrpc: "2.0", id, error: { code, message: text } });

    switch (message.method) {
      case "initialize": {
        const asked = message.params?.protocolVersion;
        return answer({
          protocolVersion: MCP_PROTOCOL_VERSIONS.includes(asked) ? asked : MCP_PROTOCOL_VERSIONS[0],
          capabilities: { tools: {} },
          serverInfo: { name: MCP_SERVER_NAME, version: "1.0.0" },
        });
      }
      case "ping":
        return answer({});
      case "tools/list":
        return answer({
          tools: this.options.start.tools.map((tool) => ({
            name: tool.name,
            description: tool.description,
            inputSchema: tool.inputSchema,
            // There are few of them and every chat needs them, so Claude
            // Code does not make the model look each one up first.
            _meta: { "anthropic/alwaysLoad": true },
          })),
        });
      case "tools/call":
        return this.onToolCall(requestId, id, message.params ?? {}, refuse);
      default:
        return refuse(-32601, `Method not found: ${String(message.method)}`);
    }
  }

  /**
   * Claude Code wants a tool run. It arrives after the answer text that led
   * to it, on the same pipe, and waits until `resolveToolCall` answers it.
   */
  private onToolCall(
    controlRequestId: string,
    rpcId: string | number,
    params: Record<string, any>,
    refuse: (code: number, text: string) => void
  ) {
    const name = params.name;
    if (
      typeof name !== "string" ||
      !this.options.start.tools.some((tool) => tool.name === name)
    ) {
      return refuse(-32602, `Unknown tool: ${String(name)}`);
    }

    // Claude Code's own id for the call, which is the one in its answer.
    const given = params._meta?.["claudecode/toolUseId"];
    const toolCallId =
      typeof given === "string" && given && !this.pendingToolCalls.has(given)
        ? given
        : `call_${crypto.randomUUID()}`;

    this.pendingToolCalls.set(toolCallId, { controlRequestId, rpcId });
    this.emit({
      kind: "tool_call_request",
      toolCallId,
      name,
      input: params.arguments ?? {},
    });
  }

  /** Claude Code stopped waiting for a tool call: the turn was interrupted, or the call took too long. */
  private onToolCallCancelled(rpcId: unknown) {
    for (const [toolCallId, pending] of this.pendingToolCalls) {
      if (pending.rpcId === rpcId) {
        this.pendingToolCalls.delete(toolCallId);
        this.emit({ kind: "tool_call_cancelled", toolCallId });
      }
    }
  }

  /** Writes one tool protocol answer back to Claude Code. */
  private answerMcp(controlRequestId: string, message: Record<string, unknown>) {
    this.write({
      type: "control_response",
      response: {
        subtype: "success",
        request_id: controlRequestId,
        response: { mcp_response: message },
      },
    });
  }

  /** Forwards an update, gathering runs of text into fewer, larger chunks. */
  private emit(update: AgentUpdate) {
    if (this.ended) return;
    if (update.kind === "agent_message_chunk" || update.kind === "agent_thought_chunk") {
      if (this.chunk && this.chunk.kind !== update.kind) this.flushChunk();
      if (this.chunk) {
        this.chunk.text += update.text;
      } else {
        this.chunk = { kind: update.kind, text: update.text };
        this.chunkTimer = setTimeout(() => this.flushChunk(), CHUNK_FLUSH_MS);
      }
      return;
    }
    this.flushChunk();
    this.options.onUpdate(update);
  }

  private flushChunk() {
    if (this.chunkTimer) clearTimeout(this.chunkTimer);
    this.chunkTimer = null;
    const chunk = this.chunk;
    this.chunk = null;
    if (chunk) this.options.onUpdate(chunk);
  }

  private onExit(code: number | null, error?: Error) {
    if (this.ended || this.stopping) return;
    const detail = error?.message || this.stderrTail.trim();
    const message =
      code === 0 && !error
        ? undefined
        : `Claude Code stopped unexpectedly${detail ? `: ${detail}` : "."}`;
    if (this.turnActive) {
      this.turnActive = false;
      this.emit({
        kind: "turn_end",
        stopReason: "error",
        error: message ?? "Claude Code stopped before it finished answering.",
      });
    }
    this.cleanUp();
    this.end(message);
  }

  private clearInterruptTimer() {
    if (this.interruptTimer) clearTimeout(this.interruptTimer);
    this.interruptTimer = null;
  }

  /** Lets go of everything but the process itself. */
  private cleanUp() {
    this.clearInterruptTimer();
    this.pendingToolCalls.clear();
    try {
      fs.rmSync(this.options.directory, { recursive: true, force: true });
    } catch (e) {
      log.warn("Could not remove the session directory", e);
    }
  }

  private end(error?: string) {
    if (this.ended) return;
    this.flushChunk();
    this.options.onUpdate({ kind: "session_end", error });
    this.ended = true;
  }
}

/**
 * Starts the person's `claude` with their environment as it is, so that it
 * signs in the way it does in their terminal. One addition: the directory of
 * the executable goes on PATH, because a `claude` installed through npm
 * needs the `node` beside it and desktop apps do not get the shell's PATH.
 */
export function spawnClaude(
  executable: string,
  args: string[],
  options: {
    cwd?: string;
    env: NodeJS.ProcessEnv;
    spawnProcess?: ClaudeCodeSessionOptions["spawnProcess"];
  }
): ChildProcess {
  const env = { ...options.env };
  const pathKey = Object.keys(env).find((key) => key.toUpperCase() === "PATH") ?? "PATH";
  const dir = path.dirname(executable);
  const current = env[pathKey] ?? "";
  if (!current.split(path.delimiter).includes(dir)) {
    env[pathKey] = current ? `${dir}${path.delimiter}${current}` : dir;
  }

  const spawnOptions: SpawnOptions = {
    cwd: options.cwd,
    env,
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
  };

  const spawnProcess = options.spawnProcess ?? spawn;

  // Node refuses to start a .cmd or .bat file without a shell.
  if (/\.(cmd|bat)$/i.test(executable)) {
    return spawnProcess(quoteForCmd(executable), args.map(quoteForCmd), {
      ...spawnOptions,
      shell: true,
    });
  }
  return spawnProcess(executable, args, spawnOptions);
}

/** Ends the process, and on Windows the processes a .cmd wrapper started. */
function killTree(child: ChildProcess) {
  if (process.platform === "win32" && child.pid) {
    spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true }).on(
      "error",
      () => child.kill()
    );
    return;
  }
  child.kill();
}

/** Every argument here is a flag, a model alias or a path the app made. */
function quoteForCmd(arg: string): string {
  if (arg.includes('"')) {
    throw new Error("Cannot pass an argument that contains a double quote.");
  }
  return /^[A-Za-z0-9_\-.:\\/=]+$/.test(arg) ? arg : `"${arg}"`;
}

function isObject(value: unknown): value is Record<string, any> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isControlRequest(
  line: unknown
): line is { type: "control_request"; request_id: string; request: Record<string, any> } {
  return (
    isObject(line) &&
    line.type === "control_request" &&
    typeof line.request_id === "string" &&
    isObject(line.request)
  );
}
