// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { AgentBridge } from "@/services/agent/AgentBridge";
import type {
  AgentAdapter,
  AgentSession,
  AgentStatus,
  AgentUpdateListener,
} from "@/services/agent/types";

function createFakeAdapter() {
  const sessions: (AgentSession & { emit: AgentUpdateListener })[] = [];
  const adapter: AgentAdapter = {
    info: { id: "fake", name: "Fake", models: [{ id: "default", name: "Default" }] },
    status: vi.fn(async (): Promise<AgentStatus> => ({ agent: "fake", availability: "ready" })),
    login: vi.fn(async ({ signal, onUpdate }) => {
      onUpdate({ url: "https://claude.ai/login" });
      await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve()));
      return { agent: "fake", availability: "signed_out" } as AgentStatus;
    }),
    startSession: vi.fn(async ({ id, onUpdate }) => {
      const session = {
        id,
        emit: onUpdate,
        prompt: vi.fn(),
        cancel: vi.fn(),
        resolveToolCall: vi.fn(),
        stop: vi.fn(async () => onUpdate({ kind: "session_end" })),
      };
      sessions.push(session);
      return session;
    }),
  };
  return { adapter, sessions };
}

const start = { agent: "fake", tools: [] };

describe("AgentBridge", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("lists its agents", () => {
    const { adapter } = createFakeAdapter();
    expect(new AgentBridge({ adapters: [adapter] }).list()).toEqual([adapter.info]);
  });

  it("does nothing when switched off", async () => {
    const { adapter } = createFakeAdapter();
    const bridge = new AgentBridge({ adapters: [adapter], disabled: true });

    expect(bridge.list()).toEqual([]);
    expect(await bridge.status("fake")).toEqual({ agent: "fake", availability: "disabled" });
    await expect(
      bridge.start({ sessionId: "s1", owner: "w1", start, onUpdate: () => {} })
    ).rejects.toThrow("switched off");
    await expect(bridge.login("fake", "l1", () => {})).rejects.toThrow("switched off");
    expect(adapter.startSession).not.toHaveBeenCalled();
    expect(adapter.status).not.toHaveBeenCalled();
  });

  it("refuses an agent it does not know", async () => {
    const bridge = new AgentBridge({ adapters: [] });
    await expect(bridge.status("nope")).rejects.toThrow("Unknown agent: nope");
  });

  it("passes prompts, tool results and updates between the client and the session", async () => {
    const { adapter, sessions } = createFakeAdapter();
    const bridge = new AgentBridge({ adapters: [adapter] });
    const onUpdate = vi.fn();
    await bridge.start({ sessionId: "s1", owner: "w1", start, onUpdate });

    bridge.prompt("s1", "w1", "hello");
    expect(sessions[0].prompt).toHaveBeenCalledWith("hello");

    sessions[0].emit({ kind: "agent_message_chunk", text: "hi" });
    expect(onUpdate).toHaveBeenCalledWith({ kind: "agent_message_chunk", text: "hi" });

    bridge.resolveToolCall("s1", "w1", "t1", { content: "ok" });
    expect(sessions[0].resolveToolCall).toHaveBeenCalledWith("t1", { content: "ok" });

    bridge.cancel("s1", "w1");
    expect(sessions[0].cancel).toHaveBeenCalled();
  });

  it("keeps a session to the window that started it", async () => {
    const { adapter, sessions } = createFakeAdapter();
    const bridge = new AgentBridge({ adapters: [adapter] });
    await bridge.start({ sessionId: "s1", owner: "w1", start, onUpdate: () => {} });

    expect(() => bridge.prompt("s1", "w2", "hello")).toThrow("Unknown agent session");
    expect(() => bridge.cancel("s1", "w2")).toThrow("Unknown agent session");
    expect(() => bridge.resolveToolCall("s1", "w2", "t1", { content: "x" })).toThrow("Unknown agent session");
    await bridge.stop("s1", "w2");
    expect(sessions[0].stop).not.toHaveBeenCalled();
  });

  it("refuses a second session with the same id", async () => {
    const { adapter } = createFakeAdapter();
    const bridge = new AgentBridge({ adapters: [adapter] });
    await bridge.start({ sessionId: "s1", owner: "w1", start, onUpdate: () => {} });
    await expect(
      bridge.start({ sessionId: "s1", owner: "w2", start, onUpdate: () => {} })
    ).rejects.toThrow("already exists");
  });

  it("stops the sessions of a window that closes, and only those", async () => {
    const { adapter, sessions } = createFakeAdapter();
    const bridge = new AgentBridge({ adapters: [adapter] });
    await bridge.start({ sessionId: "s1", owner: "w1", start, onUpdate: () => {} });
    await bridge.start({ sessionId: "s2", owner: "w2", start, onUpdate: () => {} });

    await bridge.stopOwnedBy("w1");

    expect(sessions[0].stop).toHaveBeenCalled();
    expect(sessions[1].stop).not.toHaveBeenCalled();
    expect(() => bridge.prompt("s1", "w1", "hello")).toThrow("Unknown agent session");
    bridge.prompt("s2", "w2", "hello");
  });

  it("stops a session nobody has used for a while", async () => {
    const { adapter, sessions } = createFakeAdapter();
    const bridge = new AgentBridge({ adapters: [adapter], idleTimeoutMs: 1000 });
    await bridge.start({ sessionId: "s1", owner: "w1", start, onUpdate: () => {} });

    vi.advanceTimersByTime(900);
    bridge.prompt("s1", "w1", "hello");
    vi.advanceTimersByTime(900);
    expect(sessions[0].stop).not.toHaveBeenCalled();

    vi.advanceTimersByTime(200);
    expect(sessions[0].stop).toHaveBeenCalled();
  });

  it("does not stop a session that waits for a tool call to be answered", async () => {
    const { adapter, sessions } = createFakeAdapter();
    const bridge = new AgentBridge({ adapters: [adapter], idleTimeoutMs: 1000 });
    await bridge.start({ sessionId: "s1", owner: "w1", start, onUpdate: () => {} });

    sessions[0].emit({ kind: "tool_call_request", toolCallId: "t1", name: "run_query", input: {} });
    vi.advanceTimersByTime(5000);
    expect(sessions[0].stop).not.toHaveBeenCalled();

    bridge.resolveToolCall("s1", "w1", "t1", { content: "ok" });
    vi.advanceTimersByTime(1100);
    expect(sessions[0].stop).toHaveBeenCalled();
  });

  it("lets a sign-in be given up on", async () => {
    const { adapter } = createFakeAdapter();
    const bridge = new AgentBridge({ adapters: [adapter] });
    const onUpdate = vi.fn();

    const login = bridge.login("fake", "l1", onUpdate);
    await vi.waitFor(() => expect(onUpdate).toHaveBeenCalledWith({ url: "https://claude.ai/login" }));
    bridge.cancelLogin("l1");

    expect(await login).toEqual({ agent: "fake", availability: "signed_out" });
  });
});
