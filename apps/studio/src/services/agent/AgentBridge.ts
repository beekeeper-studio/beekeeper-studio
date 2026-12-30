import fs from "fs";
import rawLog from "@bksLogger";
import type {
  AgentAdapter,
  AgentInfo,
  AgentLoginUpdate,
  AgentSession,
  AgentStartOptions,
  AgentStatus,
  AgentToolResult,
  AgentUpdate,
} from "./types";

const log = rawLog.scope("AgentBridge");

/** A session with no activity for this long is stopped. The client starts a new one. */
const DEFAULT_IDLE_TIMEOUT_MS = 30 * 60_000;
const MAX_SESSIONS_PER_OWNER = 20;

export interface AgentBridgeOptions {
  adapters: AgentAdapter[];
  /** Switched off in the app configuration. */
  disabled?: boolean;
  /** Emptied when the bridge starts: nothing in it outlives the app. */
  sessionsDirectory?: string;
  idleTimeoutMs?: number;
}

interface SessionEntry {
  session: AgentSession;
  owner: string;
  idleTimer: NodeJS.Timeout | null;
  /** Tool calls the agent is waiting on. The session is not idle while any are open. */
  waitingToolCalls: number;
}

/**
 * Lets a client hold conversations with coding agents installed on this
 * computer. It knows nothing about any one agent: adapters do, one per agent.
 *
 * Every session has an owner (the window that started it) and is stopped
 * when its owner goes away.
 */
export class AgentBridge {
  private readonly adapters = new Map<string, AgentAdapter>();
  private readonly sessions = new Map<string, SessionEntry>();
  private readonly logins = new Map<string, AbortController>();

  constructor(private readonly options: AgentBridgeOptions) {
    for (const adapter of options.adapters) {
      this.adapters.set(adapter.info.id, adapter);
    }
    if (options.sessionsDirectory) {
      try {
        fs.rmSync(options.sessionsDirectory, { recursive: true, force: true });
      } catch (e) {
        log.warn("Could not clear old agent sessions", e);
      }
    }
  }

  list(): AgentInfo[] {
    if (this.options.disabled) return [];
    return [...this.adapters.values()].map((adapter) => adapter.info);
  }

  async status(agent: string, options?: { refresh?: boolean }): Promise<AgentStatus> {
    if (this.options.disabled) {
      return { agent, availability: "disabled" };
    }
    return await this.adapter(agent).status(options);
  }

  async login(
    agent: string,
    loginId: string,
    onUpdate: (update: AgentLoginUpdate) => void
  ): Promise<AgentStatus> {
    this.guardEnabled();
    const controller = new AbortController();
    this.logins.set(loginId, controller);
    try {
      return await this.adapter(agent).login({ signal: controller.signal, onUpdate });
    } finally {
      this.logins.delete(loginId);
    }
  }

  cancelLogin(loginId: string) {
    this.logins.get(loginId)?.abort();
  }

  async start(options: {
    sessionId: string;
    owner: string;
    start: AgentStartOptions;
    onUpdate: (update: AgentUpdate) => void;
  }): Promise<void> {
    this.guardEnabled();
    if (this.sessions.has(options.sessionId)) {
      throw new Error(`Agent session ${options.sessionId} already exists.`);
    }
    const owned = [...this.sessions.values()].filter((s) => s.owner === options.owner);
    if (owned.length >= MAX_SESSIONS_PER_OWNER) {
      throw new Error("Too many agent sessions are open.");
    }

    let ended = false;
    const session = await this.adapter(options.start.agent).startSession({
      id: options.sessionId,
      start: options.start,
      onUpdate: (update) => {
        if (update.kind === "session_end") ended = true;
        const entry = this.sessions.get(options.sessionId);
        if (entry) {
          if (update.kind === "tool_call_request") entry.waitingToolCalls++;
          if (update.kind === "tool_call_cancelled") {
            entry.waitingToolCalls = Math.max(0, entry.waitingToolCalls - 1);
          }
          if (update.kind === "session_end") {
            this.forget(options.sessionId);
          } else {
            this.touch(entry);
          }
        }
        options.onUpdate(update);
      },
    });

    // It can end while it starts, for example when the program cannot run.
    if (ended) return;

    const entry: SessionEntry = {
      session,
      owner: options.owner,
      idleTimer: null,
      waitingToolCalls: 0,
    };
    this.sessions.set(options.sessionId, entry);
    this.touch(entry);
  }

  prompt(sessionId: string, owner: string, text: string) {
    const entry = this.entry(sessionId, owner);
    this.touch(entry);
    entry.session.prompt(text);
  }

  cancel(sessionId: string, owner: string) {
    this.entry(sessionId, owner).session.cancel();
  }

  resolveToolCall(sessionId: string, owner: string, toolCallId: string, result: AgentToolResult) {
    const entry = this.entry(sessionId, owner);
    entry.session.resolveToolCall(toolCallId, result);
    entry.waitingToolCalls = Math.max(0, entry.waitingToolCalls - 1);
    this.touch(entry);
  }

  async stop(sessionId: string, owner: string): Promise<void> {
    const entry = this.sessions.get(sessionId);
    // Stopping a session that is already gone is not an error.
    if (!entry || entry.owner !== owner) return;
    await entry.session.stop();
  }

  /** Stops every session a window started. Called when the window closes. */
  async stopOwnedBy(owner: string): Promise<void> {
    const owned = [...this.sessions.values()].filter((entry) => entry.owner === owner);
    await Promise.all(owned.map((entry) => entry.session.stop().catch(log.error)));
  }

  async stopAll(): Promise<void> {
    for (const controller of this.logins.values()) controller.abort();
    await Promise.all(
      [...this.sessions.values()].map((entry) => entry.session.stop().catch(log.error))
    );
  }

  private adapter(agent: string): AgentAdapter {
    const adapter = this.adapters.get(agent);
    if (!adapter) throw new Error(`Unknown agent: ${agent}`);
    return adapter;
  }

  private entry(sessionId: string, owner: string): SessionEntry {
    const entry = this.sessions.get(sessionId);
    if (!entry || entry.owner !== owner) {
      throw new Error(`Unknown agent session: ${sessionId}`);
    }
    return entry;
  }

  private guardEnabled() {
    if (this.options.disabled) {
      throw new Error("Agents are switched off in the app configuration.");
    }
  }

  private touch(entry: SessionEntry) {
    if (entry.idleTimer) clearTimeout(entry.idleTimer);
    entry.idleTimer = setTimeout(() => {
      if (entry.waitingToolCalls > 0) {
        // Someone still has to answer a tool call. Keep waiting.
        this.touch(entry);
        return;
      }
      log.info(`Stopping idle agent session ${entry.session.id}`);
      entry.session.stop().catch(log.error);
    }, this.options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS);
    // The timer alone should not keep the process alive.
    entry.idleTimer.unref?.();
  }

  private forget(sessionId: string) {
    const entry = this.sessions.get(sessionId);
    if (entry?.idleTimer) clearTimeout(entry.idleTimer);
    this.sessions.delete(sessionId);
  }
}
