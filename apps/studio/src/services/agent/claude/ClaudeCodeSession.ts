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
import type { LoopbackMcpServer, McpEndpoint, McpToolCall } from "../mcp/LoopbackMcpServer";
import { ClaudeStreamParser } from "./claudeStream";

const log = rawLog.scope("ClaudeCodeSession");

/** Tools reach Claude Code as `mcp__<this>__<tool>`. */
export const MCP_SERVER_NAME = "beekeeper";
const FALLBACK_SYSTEM_PROMPT = "You help the user work with their database.";
/** Chunks of text are gathered for this long before they are forwarded. */
const CHUNK_FLUSH_MS = 40;
/** How long a tool request waits for its call to show in the answer first. */
const TOOL_USE_SEEN_TIMEOUT_MS = 2000;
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
  mcpServer: LoopbackMcpServer;
  onUpdate: AgentUpdateListener;
  env?: NodeJS.ProcessEnv;
  /** For tests. */
  spawnProcess?: (command: string, args: string[], options: SpawnOptions) => ChildProcess;
}

interface PendingToolCall {
  resolve: (result: AgentToolResult) => void;
}

/**
 * One conversation with the person's own Claude Code, run headless. The
 * process keeps the conversation in memory: nothing is written to Claude
 * Code's session history, and its built-in tools (shell, files, web) are
 * off. The only tools it has are the ones the client offers, reached through
 * the loopback tool server.
 */
export class ClaudeCodeSession implements AgentSession {
  readonly id: string;

  private child: ChildProcess | null = null;
  private endpoint: McpEndpoint | null = null;
  private readonly parser = new ClaudeStreamParser({ mcpServerName: MCP_SERVER_NAME });
  private readonly pendingToolCalls = new Map<string, PendingToolCall>();
  private readonly seenToolUses = new Set<string>();
  private readonly toolUseWaiters = new Map<string, () => void>();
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
  static buildArgs(files: { systemPrompt: string; mcpConfig: string }, model?: string): string[] {
    const args = [
      "--print",
      "--input-format", "stream-json",
      "--output-format", "stream-json",
      "--verbose",
      "--include-partial-messages",
      "--system-prompt-file", files.systemPrompt,
      // No shell, file or web tools.
      "--tools", "",
      // Only the tool server below, whatever else is configured.
      "--mcp-config", files.mcpConfig,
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

    this.endpoint = await this.options.mcpServer.register(this.id, {
      serverName: MCP_SERVER_NAME,
      tools: start.tools,
      onToolCall: (call) => this.onToolCall(call),
    });

    const systemPromptFile = path.join(directory, "system-prompt.txt");
    const mcpConfigFile = path.join(directory, "mcp.json");
    fs.writeFileSync(systemPromptFile, start.systemPrompt?.trim() || FALLBACK_SYSTEM_PROMPT, {
      mode: 0o600,
    });
    // Holds the token of the tool server, so it is readable by the owner only.
    fs.writeFileSync(
      mcpConfigFile,
      JSON.stringify({
        mcpServers: {
          [MCP_SERVER_NAME]: {
            type: "http",
            url: this.endpoint.url,
            headers: { Authorization: `Bearer ${this.endpoint.token}` },
          },
        },
      }),
      { mode: 0o600 }
    );

    const args = ClaudeCodeSession.buildArgs(
      { systemPrompt: systemPromptFile, mcpConfig: mcpConfigFile },
      start.model
    );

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
    pending.resolve(result);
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
        case "tool_use_seen":
          this.seenToolUses.add(event.toolCallId);
          this.toolUseWaiters.get(event.toolCallId)?.();
          break;
        case "interrupt_acknowledged":
          break;
        case "update":
          if (event.update.kind === "turn_end") {
            this.turnActive = false;
            this.clearInterruptTimer();
            this.seenToolUses.clear();
          }
          this.emit(event.update);
          break;
      }
    }
  }

  /** The tool server received a call from Claude Code. */
  private async onToolCall(call: McpToolCall): Promise<AgentToolResult> {
    // The request travels on its own connection and can overtake the answer
    // text printed before it. Wait for the call to show up in the output.
    await this.waitForToolUse(call.toolCallId);
    if (call.signal.aborted || this.ended) {
      return { content: "The tool call was cancelled.", isError: true };
    }

    return new Promise<AgentToolResult>((resolve) => {
      this.pendingToolCalls.set(call.toolCallId, { resolve });
      call.signal.addEventListener("abort", () => {
        if (this.pendingToolCalls.delete(call.toolCallId)) {
          this.emit({ kind: "tool_call_cancelled", toolCallId: call.toolCallId });
          resolve({ content: "The tool call was cancelled.", isError: true });
        }
      });
      this.emit({
        kind: "tool_call_request",
        toolCallId: call.toolCallId,
        name: call.name,
        input: call.input,
      });
    });
  }

  private waitForToolUse(toolCallId: string): Promise<void> {
    if (this.seenToolUses.has(toolCallId)) return Promise.resolve();
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.toolUseWaiters.delete(toolCallId);
        resolve();
      };
      const timer = setTimeout(done, TOOL_USE_SEEN_TIMEOUT_MS);
      this.toolUseWaiters.set(toolCallId, done);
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
    for (const [, pending] of this.pendingToolCalls) {
      pending.resolve({ content: "The session has ended.", isError: true });
    }
    this.pendingToolCalls.clear();
    for (const done of [...this.toolUseWaiters.values()]) done();
    this.endpoint?.close();
    this.endpoint = null;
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
