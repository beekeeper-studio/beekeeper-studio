// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import { spawn, type SpawnOptions } from "child_process";
import { ClaudeCodeAdapter, findSignInUrl } from "@/services/agent/claude/ClaudeCodeAdapter";
import { ClaudeCodeSession } from "@/services/agent/claude/ClaudeCodeSession";
import type { AgentSession, AgentUpdate } from "@/services/agent/types";

const fakeClaude = path.join(__dirname, "fixtures", "fakeClaude.mjs");

const tools = [
  {
    name: "run_query",
    description: "Run a query",
    inputSchema: { type: "object", properties: { query: { type: "string" } } },
  },
];

describe("Claude Code adapter", () => {
  let tmp: string;
  let env: NodeJS.ProcessEnv;
  let sessions: AgentSession[];
  let spawned: { command: string; args: string[]; options: SpawnOptions }[];

  function createAdapter(options: Partial<ConstructorParameters<typeof ClaudeCodeAdapter>[0]> = {}) {
    return new ClaudeCodeAdapter({
      sessionsDirectory: path.join(tmp, "sessions"),
      env,
      findBinary: async () => "/opt/claude/bin/claude",
      // Runs the stand-in script with the program running the tests.
      spawnProcess: (command, args, spawnOptions) => {
        spawned.push({ command, args, options: spawnOptions });
        return spawn(process.execPath, [fakeClaude, ...args], spawnOptions);
      },
      ...options,
    });
  }

  async function startSession(start: { model?: string; systemPrompt?: string } = {}) {
    const updates: AgentUpdate[] = [];
    const session = await createAdapter().startSession({
      id: `session-${sessions.length + 1}`,
      start: { agent: "claude-code", tools, ...start },
      onUpdate: (update) => updates.push(update),
    });
    sessions.push(session);
    const waitFor = (kind: AgentUpdate["kind"], count = 1) =>
      vi.waitFor(
        () => expect(updates.filter((u) => u.kind === kind).length).toBeGreaterThanOrEqual(count),
        { timeout: 10_000 }
      );
    const text = () =>
      updates
        .flatMap((u) => (u.kind === "agent_message_chunk" ? [u.text] : []))
        .join("");
    return { session, updates, waitFor, text };
  }

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bks-agent-"));
    sessions = [];
    spawned = [];
    env = {
      ...process.env,
      FAKE_CLAUDE_AUTH: '{"loggedIn":false,"authMethod":"none"}',
      FAKE_CLAUDE_ARGS_FILE: path.join(tmp, "args.json"),
    };
  });

  afterEach(async () => {
    await Promise.all(sessions.map((session) => session.stop()));
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  describe("status", () => {
    it("says when Claude Code is not installed", async () => {
      const adapter = createAdapter({ findBinary: async () => null });
      expect(await adapter.status()).toEqual({
        agent: "claude-code",
        availability: "not_installed",
        message: undefined,
      });
    });

    it("says when it is installed but signed out", async () => {
      expect(await createAdapter().status()).toEqual({
        agent: "claude-code",
        availability: "signed_out",
        executablePath: "/opt/claude/bin/claude",
        version: "9.9.9",
        authMethod: "none",
      });
    });

    it("reports the account Claude Code is signed in to", async () => {
      env.FAKE_CLAUDE_AUTH = JSON.stringify({
        loggedIn: true,
        authMethod: "claude.ai",
        email: "someone@example.com",
        orgName: "Example",
        subscriptionType: "max",
        loginExpiresAt: null,
      });
      expect(await createAdapter().status()).toMatchObject({
        availability: "ready",
        authMethod: "claude.ai",
        account: { email: "someone@example.com", organization: "Example", plan: "max" },
      });
    });

    it("reports an error when the status cannot be read", async () => {
      env.FAKE_CLAUDE_AUTH = "Unknown command: auth";
      expect(await createAdapter().status()).toMatchObject({
        availability: "error",
        version: "9.9.9",
      });
    });

    it("does not look for the executable in a sandboxed build", async () => {
      const findBinary = vi.fn(async () => "/opt/claude/bin/claude");
      const adapter = createAdapter({ findBinary, unsupportedReason: "Sandboxed." });
      expect(await adapter.status()).toEqual({
        agent: "claude-code",
        availability: "unsupported",
        message: "Sandboxed.",
      });
      expect(findBinary).not.toHaveBeenCalled();
    });

    it("passes the environment through and adds the executable's directory to PATH", async () => {
      env.ANTHROPIC_API_KEY = "kept-as-is";
      await createAdapter().status();
      const spawnEnv = spawned[0].options.env;
      expect(spawnEnv.ANTHROPIC_API_KEY).toBe("kept-as-is");
      expect(spawnEnv.FAKE_CLAUDE_AUTH).toBe(env.FAKE_CLAUDE_AUTH);
      expect(spawnEnv.PATH.split(path.delimiter)[0]).toBe("/opt/claude/bin");
    });
  });

  describe("login", () => {
    it("runs Claude Code's own sign-in and reports the page it opened", async () => {
      const marker = path.join(tmp, "signed-in");
      env.FAKE_CLAUDE_LOGIN_MARKER = marker;
      const onUpdate = vi.fn();

      const status = await createAdapter().login({ signal: new AbortController().signal, onUpdate });

      expect(spawned[0].args).toEqual(["auth", "login"]);
      expect(fs.existsSync(marker)).toBe(true);
      expect(onUpdate).toHaveBeenCalledWith({ url: "https://claude.ai/oauth/authorize?code=true" });
      expect(status.availability).toBe("signed_out");
    });

    it("can be given up on", async () => {
      env.FAKE_CLAUDE_LOGIN_MS = "60000";
      const controller = new AbortController();
      const onUpdate = vi.fn(() => controller.abort());
      const started = Date.now();
      await createAdapter().login({ signal: controller.signal, onUpdate });
      expect(Date.now() - started).toBeLessThan(10_000);
    });

    it("only passes on a sign-in page of Anthropic", () => {
      expect(findSignInUrl("visit:\nhttps://claude.ai/oauth/authorize?x=1\nPaste code")).toBe(
        "https://claude.ai/oauth/authorize?x=1"
      );
      expect(findSignInUrl("https://platform.claude.com/oauth\n")).toBe("https://platform.claude.com/oauth");
      expect(findSignInUrl("see https://example.com/claude.ai and https://notclaude.ai/x\n")).toBeUndefined();
      expect(findSignInUrl("no link")).toBeUndefined();
      // Output arrives in pieces. A link is only taken once its line is complete.
      expect(findSignInUrl("visit:\nhttps://claude.ai/oauth/authorize?z-abc")).toBeUndefined();
      expect(findSignInUrl("visit:\nhttps://claude.ai/oauth/authorize?z-abcdef\nPaste")).toBe(
        "https://claude.ai/oauth/authorize?z-abcdef"
      );
    });
  });

  describe("session", () => {
    it("starts Claude Code headless with its own tools off", async () => {
      const { session, waitFor } = await startSession({ model: "sonnet", systemPrompt: "You are a SQL helper." });
      session.prompt("hello");
      await waitFor("turn_end");

      const { args, cwd, systemPrompt } = JSON.parse(fs.readFileSync(env.FAKE_CLAUDE_ARGS_FILE, "utf8"));
      const directory = path.join(tmp, "sessions", "session-1");
      expect(args).toEqual([
        "--print",
        "--input-format", "stream-json",
        "--output-format", "stream-json",
        "--verbose",
        "--include-partial-messages",
        "--system-prompt-file", path.join(directory, "system-prompt.txt"),
        "--tools", "",
        "--strict-mcp-config",
        "--allowedTools", "mcp__beekeeper__*",
        "--setting-sources", "user",
        "--disable-slash-commands",
        "--no-session-persistence",
        "--model", "sonnet",
      ]);
      // Would make Claude Code ignore a subscription sign-in.
      expect(args).not.toContain("--bare");
      expect(fs.realpathSync(cwd)).toBe(fs.realpathSync(directory));
      expect(systemPrompt).toBe("You are a SQL helper.");
    });

    it("gives Claude Code full paths even when the sessions folder is a relative one", async () => {
      const updates: AgentUpdate[] = [];
      const relative = path.relative(process.cwd(), path.join(tmp, "sessions"));
      const session = await createAdapter({ sessionsDirectory: relative }).startSession({
        id: "session-1",
        start: { agent: "claude-code", tools, systemPrompt: "You are a SQL helper." },
        onUpdate: (update) => updates.push(update),
      });
      sessions.push(session);
      session.prompt("hello");
      await vi.waitFor(() => expect(updates.some((u) => u.kind === "turn_end")).toBe(true), { timeout: 10_000 });

      const { args, systemPrompt } = JSON.parse(fs.readFileSync(env.FAKE_CLAUDE_ARGS_FILE, "utf8"));
      const directory = path.join(tmp, "sessions", "session-1");
      expect(args[args.indexOf("--system-prompt-file") + 1]).toBe(path.join(directory, "system-prompt.txt"));
      expect(systemPrompt).toBe("You are a SQL helper.");
    });

    it("leaves the model to Claude Code when none is chosen", () => {
      const files = { systemPrompt: "/s" };
      expect(ClaudeCodeSession.buildArgs(files)).not.toContain("--model");
      expect(ClaudeCodeSession.buildArgs(files, "default")).not.toContain("--model");
      expect(() => ClaudeCodeSession.buildArgs(files, "sonnet; rm -rf /")).toThrow("Invalid model name");
    });

    it("offers its tools over Claude Code's own pipe", async () => {
      const { session, waitFor } = await startSession();
      session.prompt("hello");
      await waitFor("turn_end");

      const { args, initialize, toolList } = JSON.parse(fs.readFileSync(env.FAKE_CLAUDE_ARGS_FILE, "utf8"));
      // No tool server is named on the command line: there is none.
      expect(args).not.toContain("--mcp-config");
      expect(initialize).toEqual({
        subtype: "initialize",
        sdkMcpServers: ["beekeeper"],
        sdkMcpServerConfigs: { beekeeper: { timeout: 24 * 60 * 60_000 } },
      });
      expect(toolList).toEqual({
        tools: [{ ...tools[0], _meta: { "anthropic/alwaysLoad": true } }],
      });
    });

    it("writes only the prompt to disk, readable by its owner alone", async () => {
      await startSession();
      const directory = path.join(tmp, "sessions", "session-1");
      expect(fs.readdirSync(directory)).toEqual(["system-prompt.txt"]);
      if (process.platform !== "win32") {
        expect(fs.statSync(path.join(directory, "system-prompt.txt")).mode & 0o777).toBe(0o600);
      }
    });

    it("ends the session when Claude Code does not take the tools", async () => {
      env.FAKE_CLAUDE_NO_HOST_TOOLS = "1";
      const { session, updates, waitFor } = await startSession();
      session.prompt("hello");
      await waitFor("session_end");
      expect(updates).toContainEqual({
        kind: "turn_end",
        stopReason: "error",
        error: "Claude Code could not connect to the database tools.",
      });
    });

    it("streams the answer and ends the turn", async () => {
      const { session, updates, waitFor, text } = await startSession();
      session.prompt("hello");
      await waitFor("turn_end");

      expect(text()).toBe("echo: hello");
      expect(updates.at(-1)).toEqual({ kind: "turn_end", stopReason: "end_turn", error: undefined });
      expect(updates.find((u) => u.kind === "usage_update")).toEqual({
        kind: "usage_update",
        usage: { inputTokens: 15, cachedInputTokens: 5, outputTokens: 7 },
      });
    });

    it("holds several turns in one session", async () => {
      const { session, waitFor, text } = await startSession();
      session.prompt("one");
      await waitFor("turn_end");
      session.prompt("two");
      await waitFor("turn_end", 2);
      expect(text()).toBe("echo: oneecho: two");
    });

    it("does not let user text run a Claude Code command", async () => {
      const { session, waitFor, text } = await startSession();
      session.prompt("/clear");
      await waitFor("turn_end");
      expect(text()).toBe("echo:  /clear");
    });

    it("asks the client to run a tool and gives the result back", async () => {
      const { session, updates, waitFor, text } = await startSession();
      session.prompt('TOOL run_query {"query":"select 1"}');
      await waitFor("tool_call_request");

      // The text before the tool call arrives first.
      expect(updates.map((u) => u.kind)).toEqual(["agent_message_chunk", "usage_update", "tool_call_request"]);
      const request = updates.at(-1);
      expect(request).toEqual({
        kind: "tool_call_request",
        toolCallId: "toolu_1",
        name: "run_query",
        input: { query: "select 1" },
      });

      session.resolveToolCall("toolu_1", { content: "1 row" });
      await waitFor("turn_end");
      expect(text()).toBe("Calling run_query.\n\nTool said: ok 1 row");
    });

    it("passes on a declined tool call as an error", async () => {
      const { session, waitFor, text } = await startSession();
      session.prompt('TOOL run_query {"query":"drop table users"}');
      await waitFor("tool_call_request");
      session.resolveToolCall("toolu_1", { content: "The user declined.", isError: true });
      await waitFor("turn_end");
      expect(text()).toContain("Tool said: error The user declined.");
    });

    it("refuses a tool the client did not offer", async () => {
      const { session, updates, waitFor, text } = await startSession();
      session.prompt("TOOL drop_everything {}");
      await waitFor("turn_end");
      expect(updates.some((u) => u.kind === "tool_call_request")).toBe(false);
      expect(text()).toContain("Tool said: error Unknown tool: drop_everything");
    });

    it("makes up an id for a tool call that comes without one", async () => {
      env.FAKE_CLAUDE_NO_TOOL_USE_ID = "1";
      const { session, updates, waitFor, text } = await startSession();
      session.prompt('TOOL run_query {"query":"select 1"}');
      await waitFor("tool_call_request");
      const request = updates.find((u) => u.kind === "tool_call_request");
      const toolCallId = request?.kind === "tool_call_request" ? request.toolCallId : "";
      expect(toolCallId).toMatch(/^call_/);
      session.resolveToolCall(toolCallId, { content: "1 row" });
      await waitFor("turn_end");
      expect(text()).toContain("Tool said: ok 1 row");
    });

    it("refuses a result for a tool call nobody is waiting on", async () => {
      const { session } = await startSession();
      expect(() => session.resolveToolCall("toolu_nope", { content: "x" })).toThrow("No tool call is waiting");
    });

    it("interrupts a turn and stays usable", async () => {
      const { session, updates, waitFor } = await startSession();
      session.prompt("SLOW");
      await waitFor("agent_message_chunk");
      session.cancel();
      await waitFor("turn_end");
      expect(updates.at(-1)).toEqual({ kind: "turn_end", stopReason: "cancelled", error: undefined });

      session.prompt("still there?");
      await waitFor("turn_end", 2);
      expect(updates.at(-1)).toEqual({ kind: "turn_end", stopReason: "end_turn", error: undefined });
    });

    it("tells the client when an interrupt ends a waiting tool call", async () => {
      const { session, updates, waitFor } = await startSession();
      session.prompt('TOOL run_query {"query":"select 1"}');
      await waitFor("tool_call_request");
      session.cancel();
      await waitFor("turn_end");
      expect(updates).toContainEqual({ kind: "tool_call_cancelled", toolCallId: "toolu_1" });
      expect(updates.at(-1)).toMatchObject({ kind: "turn_end", stopReason: "cancelled" });
      // Its result is no longer wanted.
      expect(() => session.resolveToolCall("toolu_1", { content: "late" })).toThrow("No tool call is waiting");
    });

    it("reports an error Claude Code ends a turn with", async () => {
      const { session, updates, waitFor, text } = await startSession();
      session.prompt("FAIL");
      await waitFor("turn_end");
      expect(updates.at(-1)).toEqual({
        kind: "turn_end",
        stopReason: "error",
        error: "API Error: usage limit reached",
      });
      expect(text()).toBe("");
    });

    it("reports a crash and ends the session", async () => {
      const { session, updates, waitFor } = await startSession();
      session.prompt("CRASH");
      await waitFor("session_end");
      expect(updates.slice(-2)).toEqual([
        { kind: "turn_end", stopReason: "error", error: "Claude Code stopped unexpectedly: something broke" },
        { kind: "session_end", error: "Claude Code stopped unexpectedly: something broke" },
      ]);
      expect(() => session.prompt("again")).toThrow("has ended");
    });

    it("stops the process and removes what it wrote", async () => {
      const { session, updates, waitFor } = await startSession();
      session.prompt("hello");
      await waitFor("turn_end");
      const directory = path.join(tmp, "sessions", "session-1");
      expect(fs.existsSync(directory)).toBe(true);

      await session.stop();
      await session.stop();

      expect(updates.filter((u) => u.kind === "session_end")).toEqual([{ kind: "session_end", error: undefined }]);
      expect(fs.existsSync(directory)).toBe(false);
    });

    it("refuses a session id that could leave the sessions directory", async () => {
      await expect(
        createAdapter().startSession({
          id: "../../elsewhere",
          start: { agent: "claude-code", tools },
          onUpdate: () => {},
        })
      ).rejects.toThrow("Invalid session id");
    });
  });
});
