import { describe, it, expect, vi, beforeEach, type Mock } from "vitest";
import { PluginAgentClient } from "@/services/plugin/web/PluginAgentClient";
import type { UtilityConnection } from "@/lib/utility/UtilityConnection";

function createUtility() {
  const listeners = new Map<string, { type: string; listener: (input: unknown) => void }>();
  let nextId = 0;
  const utility = {
    send: vi.fn(async (name: string) => {
      if (name === "agent/status" || name === "agent/login") {
        return { agent: "claude-code", availability: "ready" };
      }
      return undefined;
    }),
    addListener: vi.fn((type: string, listener: (input: unknown) => void) => {
      const id = `listener-${nextId++}`;
      listeners.set(id, { type, listener });
      return id;
    }),
    removeListener: vi.fn((id: string) => listeners.delete(id)),
  };
  /** Delivers a message from the utility process, as UtilityConnection would. */
  const push = (type: string, input: unknown) => {
    for (const entry of listeners.values()) {
      if (entry.type === type) entry.listener(input);
    }
  };
  return { utility, listeners, push };
}

const tools = [{ name: "run_query", description: "Run a query", inputSchema: { type: "object" } }];

describe("PluginAgentClient", () => {
  let utility: ReturnType<typeof createUtility>;
  let notify: Mock<(iframe: HTMLIFrameElement, name: string, args: unknown) => void>;
  let client: PluginAgentClient;
  let viewA: HTMLIFrameElement;
  let viewB: HTMLIFrameElement;

  beforeEach(() => {
    utility = createUtility();
    notify = vi.fn();
    client = new PluginAgentClient(utility.utility as unknown as UtilityConnection, notify);
    viewA = document.createElement("iframe");
    viewB = document.createElement("iframe");
  });

  const start = (view: HTMLIFrameElement) =>
    client.handle("agent.start", { agent: "claude-code", model: "sonnet", systemPrompt: "Be brief.", tools }, view) as Promise<{
      sessionId: string;
    }>;

  it("knows which requests are its own", () => {
    expect(PluginAgentClient.handles("agent.list")).toBe(true);
    expect(PluginAgentClient.handles("runQuery")).toBe(false);
    expect(PluginAgentClient.handles(undefined)).toBe(false);
  });

  it("starts a session and listens for its updates before it starts", async () => {
    const { sessionId } = await start(viewA);

    expect(utility.utility.send).toHaveBeenCalledWith("agent/start", {
      sessionId,
      options: { agent: "claude-code", model: "sonnet", systemPrompt: "Be brief.", tools },
    });
    expect(utility.utility.addListener.mock.invocationCallOrder[0]).toBeLessThan(
      utility.utility.send.mock.invocationCallOrder[0]
    );

    utility.push(`agentUpdate/${sessionId}`, { kind: "agent_message_chunk", text: "hi" });
    expect(notify).toHaveBeenCalledWith(viewA, "agent.update", {
      sessionId,
      update: { kind: "agent_message_chunk", text: "hi" },
    });
  });

  it("passes prompts, tool results and interrupts to the session", async () => {
    const { sessionId } = await start(viewA);

    await client.handle("agent.prompt", { sessionId, text: "hello" }, viewA);
    await client.handle("agent.toolResult", { sessionId, toolCallId: "t1", result: { content: "", isError: true } }, viewA);
    await client.handle("agent.cancel", { sessionId }, viewA);

    expect(utility.utility.send).toHaveBeenCalledWith("agent/prompt", { sessionId, text: "hello" });
    expect(utility.utility.send).toHaveBeenCalledWith("agent/toolResult", {
      sessionId,
      toolCallId: "t1",
      result: { content: "", isError: true },
    });
    expect(utility.utility.send).toHaveBeenCalledWith("agent/cancel", { sessionId });
  });

  it("keeps a session to the view that started it", async () => {
    const { sessionId } = await start(viewA);

    await expect(client.handle("agent.prompt", { sessionId, text: "hello" }, viewB)).rejects.toThrow("Unknown agent session");
    await expect(client.handle("agent.cancel", { sessionId }, viewB)).rejects.toThrow("Unknown agent session");
    await expect(
      client.handle("agent.toolResult", { sessionId, toolCallId: "t1", result: { content: "x" } }, viewB)
    ).rejects.toThrow("Unknown agent session");
    await client.handle("agent.stop", { sessionId }, viewB);

    expect(utility.utility.send.mock.calls.map(([name]) => name)).toEqual(["agent/start"]);
  });

  it("stops a session and forgets it", async () => {
    const { sessionId } = await start(viewA);
    await client.handle("agent.stop", { sessionId }, viewA);

    expect(utility.utility.send).toHaveBeenCalledWith("agent/stop", { sessionId });
    expect(utility.listeners.size).toBe(0);
    await expect(client.handle("agent.prompt", { sessionId, text: "hello" }, viewA)).rejects.toThrow("Unknown agent session");
  });

  it("forgets a session that ended by itself", async () => {
    const { sessionId } = await start(viewA);
    utility.push(`agentUpdate/${sessionId}`, { kind: "session_end" });

    expect(notify).toHaveBeenCalledWith(viewA, "agent.update", { sessionId, update: { kind: "session_end" } });
    expect(utility.listeners.size).toBe(0);
  });

  it("forgets a session that failed to start", async () => {
    utility.utility.send.mockRejectedValueOnce(new Error("Claude Code is not installed."));
    await expect(start(viewA)).rejects.toThrow("not installed");
    expect(utility.listeners.size).toBe(0);
  });

  it("stops what a view started when the view is removed", async () => {
    const a = await start(viewA);
    const b = await start(viewB);

    client.releaseView(viewA);

    await vi.waitFor(() =>
      expect(utility.utility.send).toHaveBeenCalledWith("agent/stop", { sessionId: a.sessionId })
    );
    expect(utility.utility.send).not.toHaveBeenCalledWith("agent/stop", { sessionId: b.sessionId });
  });

  it("sends nothing more to a view that was removed", async () => {
    const a = await start(viewA);
    const b = await start(viewB);
    const login = client.handle("agent.login", { agent: "claude-code" }, viewA);
    const loginCall = utility.utility.send.mock.calls.find(([name]) => name === "agent/login");
    const { loginId } = (loginCall as unknown as [string, { loginId: string }])[1];
    notify.mockClear();

    client.releaseView(viewA);
    // What stopping the session reports arrives after the view is gone.
    utility.push(`agentUpdate/${a.sessionId}`, { kind: "turn_end", reason: "cancelled" });
    utility.push(`agentUpdate/${a.sessionId}`, { kind: "session_end" });
    utility.push(`agentLogin/${loginId}`, { url: "https://claude.ai/oauth/authorize" });
    utility.push(`agentUpdate/${b.sessionId}`, { kind: "text", text: "Hello" });
    await login;

    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(viewB, "agent.update", {
      sessionId: b.sessionId,
      update: { kind: "text", text: "Hello" },
    });
    expect(utility.utility.send).toHaveBeenCalledWith("agent/cancelLogin", { loginId });
  });

  it("reports the sign-in page to the view that asked, and the status when it is over", async () => {
    let finishLogin: (status: unknown) => void;
    utility.utility.send.mockImplementationOnce(
      () => new Promise((resolve) => (finishLogin = resolve))
    );

    const login = client.handle("agent.login", { agent: "claude-code" }, viewA);
    const [, { loginId }] = utility.utility.send.mock.calls[0] as unknown as [string, { loginId: string }];
    utility.push(`agentLogin/${loginId}`, { url: "https://claude.ai/oauth/authorize" });

    expect(notify).toHaveBeenCalledWith(viewA, "agent.loginUpdate", {
      agent: "claude-code",
      url: "https://claude.ai/oauth/authorize",
    });

    await client.handle("agent.cancelLogin", { agent: "claude-code" }, viewB);
    expect(utility.utility.send).not.toHaveBeenCalledWith("agent/cancelLogin", { loginId });
    await client.handle("agent.cancelLogin", { agent: "claude-code" }, viewA);
    expect(utility.utility.send).toHaveBeenCalledWith("agent/cancelLogin", { loginId });

    finishLogin({ agent: "claude-code", availability: "ready" });
    expect(await login).toEqual({ agent: "claude-code", availability: "ready" });
    expect(utility.listeners.size).toBe(0);
  });

  it("refuses arguments of the wrong shape", async () => {
    await expect(client.handle("agent.status", {}, viewA)).rejects.toThrow("agent must be a string");
    await expect(client.handle("agent.start", { agent: "claude-code" }, viewA)).rejects.toThrow("tools must be an array");
    await expect(
      client.handle("agent.start", { agent: "claude-code", tools: [{ name: "bad name!", description: "", inputSchema: {} }] }, viewA)
    ).rejects.toThrow("Invalid tool name");
    await expect(
      client.handle("agent.start", { agent: "claude-code", tools: [{ name: "ok", description: "" }] }, viewA)
    ).rejects.toThrow("needs an inputSchema");
    await expect(client.handle("agent.somethingElse", {}, viewA)).rejects.toThrow("Unknown request");
    expect(utility.utility.send).not.toHaveBeenCalled();
  });
});
