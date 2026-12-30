import type { UtilityConnection } from "@/lib/utility/UtilityConnection";
import type {
  AgentLoginUpdate,
  AgentStartOptions,
  AgentToolDefinition,
  AgentUpdate,
} from "@/services/agent/types";

type Notify = (iframe: HTMLIFrameElement, name: string, args: unknown) => void;

interface SessionRecord {
  iframe: HTMLIFrameElement;
  listenerId: string;
}

interface LoginRecord {
  iframe: HTMLIFrameElement;
  agent: string;
}

/**
 * Handles a plugin view's `agent.*` requests by passing them to the agent
 * bridge in the utility process.
 *
 * | Request             | Arguments                                  | Result            |
 * | ------------------- | ------------------------------------------ | ----------------- |
 * | `agent.list`        |                                            | `AgentInfo[]`     |
 * | `agent.status`      | `{ agent, refresh? }`                      | `AgentStatus`     |
 * | `agent.login`       | `{ agent }`                                | `AgentStatus`     |
 * | `agent.cancelLogin` | `{ agent }`                                |                   |
 * | `agent.start`       | `{ agent, model?, systemPrompt?, tools }`  | `{ sessionId }`   |
 * | `agent.prompt`      | `{ sessionId, text }`                      |                   |
 * | `agent.cancel`      | `{ sessionId }`                            |                   |
 * | `agent.toolResult`  | `{ sessionId, toolCallId, result }`        |                   |
 * | `agent.stop`        | `{ sessionId }`                            |                   |
 *
 * Two notifications go back to the view that made the request:
 * `agent.update` (`{ sessionId, update }`) and `agent.loginUpdate`
 * (`{ agent, url? }`).
 *
 * A session belongs to the view that started it. No other view can use it,
 * and it is stopped when that view goes away.
 */
export class PluginAgentClient {
  private readonly sessions = new Map<string, SessionRecord>();
  private readonly logins = new Map<string, LoginRecord>();

  constructor(
    private readonly utility: UtilityConnection,
    private readonly notify: Notify
  ) {}

  static handles(name: unknown): boolean {
    return typeof name === "string" && name.startsWith("agent.");
  }

  async handle(name: string, rawArgs: unknown, source: HTMLIFrameElement): Promise<unknown> {
    const args = (typeof rawArgs === "object" && rawArgs !== null ? rawArgs : {}) as Record<string, unknown>;

    switch (name) {
      case "agent.list":
        return await this.utility.send("agent/list");

      case "agent.status":
        return await this.utility.send("agent/status", {
          agent: text(args.agent, "agent"),
          refresh: args.refresh === true,
        });

      case "agent.login":
        return await this.login(text(args.agent, "agent"), source);

      case "agent.cancelLogin": {
        const agent = text(args.agent, "agent");
        for (const [loginId, login] of this.logins) {
          if (login.iframe === source && login.agent === agent) {
            await this.utility.send("agent/cancelLogin", { loginId });
          }
        }
        return;
      }

      case "agent.start":
        return await this.start(args, source);

      case "agent.prompt":
        return await this.utility.send("agent/prompt", {
          sessionId: this.owned(args.sessionId, source),
          text: text(args.text, "text"),
        });

      case "agent.cancel":
        return await this.utility.send("agent/cancel", {
          sessionId: this.owned(args.sessionId, source),
        });

      case "agent.toolResult": {
        const result = (args.result ?? {}) as Record<string, unknown>;
        return await this.utility.send("agent/toolResult", {
          sessionId: this.owned(args.sessionId, source),
          toolCallId: text(args.toolCallId, "toolCallId"),
          result: {
            content: text(result.content, "result.content", true),
            isError: result.isError === true,
          },
        });
      }

      case "agent.stop": {
        const sessionId = text(args.sessionId, "sessionId");
        if (this.sessions.get(sessionId)?.iframe !== source) return;
        await this.stop(sessionId);
        return;
      }

      default:
        throw new Error(`Unknown request: ${name}`);
    }
  }

  /**
   * Stops everything a view started. Called when the view is removed, so the
   * view is forgotten first: nothing is left to hear what stopping reports.
   */
  releaseView(iframe: HTMLIFrameElement) {
    for (const [sessionId, session] of this.sessions) {
      if (session.iframe !== iframe) continue;
      this.forget(sessionId);
      this.utility.send("agent/stop", { sessionId }).catch(() => {});
    }
    for (const [loginId, login] of this.logins) {
      if (login.iframe !== iframe) continue;
      this.logins.delete(loginId);
      this.utility.send("agent/cancelLogin", { loginId }).catch(() => {});
    }
  }

  dispose() {
    for (const session of new Set([...this.sessions.values()].map((s) => s.iframe))) {
      this.releaseView(session);
    }
    for (const login of new Set([...this.logins.values()].map((l) => l.iframe))) {
      this.releaseView(login);
    }
  }

  private async login(agent: string, source: HTMLIFrameElement) {
    const loginId = crypto.randomUUID();
    const listenerId = this.utility.addListener(
      `agentLogin/${loginId}`,
      (update: AgentLoginUpdate) => {
        if (!this.logins.has(loginId)) return;
        this.notify(source, "agent.loginUpdate", { agent, url: update.url });
      }
    );
    this.logins.set(loginId, { iframe: source, agent });
    try {
      return await this.utility.send("agent/login", { agent, loginId });
    } finally {
      this.logins.delete(loginId);
      this.utility.removeListener(listenerId);
    }
  }

  private async start(args: Record<string, unknown>, source: HTMLIFrameElement) {
    const options: AgentStartOptions = {
      agent: text(args.agent, "agent"),
      model: args.model === undefined ? undefined : text(args.model, "model"),
      systemPrompt:
        args.systemPrompt === undefined ? undefined : text(args.systemPrompt, "systemPrompt", true),
      tools: toolDefinitions(args.tools),
    };

    // The id is made here, and the listener added before the session starts,
    // so that no update can arrive before something is listening for it.
    const sessionId = crypto.randomUUID();
    const listenerId = this.utility.addListener(
      `agentUpdate/${sessionId}`,
      (update: AgentUpdate) => {
        this.notify(source, "agent.update", { sessionId, update });
        if (update.kind === "session_end") this.forget(sessionId);
      }
    );
    this.sessions.set(sessionId, { iframe: source, listenerId });

    try {
      await this.utility.send("agent/start", { sessionId, options });
    } catch (e) {
      this.forget(sessionId);
      throw e;
    }
    return { sessionId };
  }

  private async stop(sessionId: string) {
    try {
      await this.utility.send("agent/stop", { sessionId });
    } finally {
      this.forget(sessionId);
    }
  }

  private forget(sessionId: string) {
    const session = this.sessions.get(sessionId);
    if (!session) return;
    this.utility.removeListener(session.listenerId);
    this.sessions.delete(sessionId);
  }

  /** Returns the session id if the session belongs to the view asking. */
  private owned(sessionId: unknown, source: HTMLIFrameElement): string {
    const id = text(sessionId, "sessionId");
    if (this.sessions.get(id)?.iframe !== source) {
      throw new Error(`Unknown agent session: ${id}`);
    }
    return id;
  }
}

function text(value: unknown, name: string, allowEmpty = false): string {
  if (typeof value !== "string" || (!allowEmpty && value === "")) {
    throw new Error(`Invalid argument: ${name} must be a string.`);
  }
  return value;
}

function toolDefinitions(value: unknown): AgentToolDefinition[] {
  if (!Array.isArray(value)) {
    throw new Error("Invalid argument: tools must be an array.");
  }
  return value.map((tool) => {
    const name = text(tool?.name, "tools[].name");
    // Reaches the agent as part of a longer tool name.
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(name)) {
      throw new Error(`Invalid tool name: ${name}`);
    }
    if (typeof tool.inputSchema !== "object" || tool.inputSchema === null) {
      throw new Error(`Invalid argument: tool ${name} needs an inputSchema.`);
    }
    return {
      name,
      description: text(tool.description, "tools[].description", true),
      inputSchema: tool.inputSchema,
    };
  });
}
