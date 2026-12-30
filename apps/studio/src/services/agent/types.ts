/**
 * Types for the agent bridge: a way for the bundled AI Shell to hold a
 * conversation with a coding agent that is installed on this computer and
 * signed in by the person using it (Claude Code today).
 *
 * The shapes follow the Agent Client Protocol (ACP) where it has an
 * equivalent, so an ACP adapter can sit beside the Claude Code one later:
 *
 * | Bridge                     | ACP                                   |
 * | -------------------------- | ------------------------------------- |
 * | `AgentInfo`                | `initialize` result (`agentInfo`)     |
 * | `AgentStatus` / login      | `authMethods` / `authenticate`        |
 * | `AgentStartOptions`        | `session/new`                         |
 * | prompt / cancel            | `session/prompt` / `session/cancel`   |
 * | `AgentUpdate`              | `session/update`                      |
 * | `AgentStopReason`          | `session/prompt` stop reasons         |
 *
 * Tools are the one place the bridge goes beyond ACP: the client hands the
 * agent a fixed list of tools (`AgentToolDefinition`), the agent's own shell,
 * file and web tools are switched off, and every call comes back to the
 * client as a `tool_call_request` update.
 */

export interface AgentModel {
  /** Passed to the agent as is. For Claude Code this is a model alias. */
  id: string;
  name: string;
}

export interface AgentInfo {
  id: string;
  name: string;
  models: AgentModel[];
}

export type AgentAvailability =
  /** Installed and signed in. */
  | "ready"
  | "not_installed"
  | "signed_out"
  /** This build of the app cannot run programs outside its sandbox. */
  | "unsupported"
  /** Switched off in the app configuration. */
  | "disabled"
  | "error";

export interface AgentStatus {
  agent: string;
  availability: AgentAvailability;
  version?: string;
  executablePath?: string;
  /** How the agent says it is signed in, in its own words (e.g. `claude.ai`). */
  authMethod?: string;
  account?: {
    email?: string;
    organization?: string;
    plan?: string;
  };
  /** Extra detail for `unsupported` and `error`. */
  message?: string;
}

export interface AgentLoginUpdate {
  /** The page the agent opened for sign-in, when it printed one. */
  url?: string;
}

export interface AgentToolDefinition {
  name: string;
  description: string;
  /** JSON Schema of the tool's arguments. */
  inputSchema: Record<string, unknown>;
}

export interface AgentToolResult {
  content: string;
  isError?: boolean;
}

export interface AgentStartOptions {
  agent: string;
  /** One of the agent's `models[].id`. Left out, the agent picks its default. */
  model?: string;
  systemPrompt?: string;
  tools: AgentToolDefinition[];
}

export type AgentStopReason =
  | "end_turn"
  | "max_tokens"
  | "max_turn_requests"
  | "refusal"
  | "cancelled"
  | "error";

export interface AgentUsage {
  inputTokens?: number;
  outputTokens?: number;
  cachedInputTokens?: number;
}

export type AgentUpdate =
  | { kind: "agent_message_chunk"; text: string }
  | { kind: "agent_thought_chunk"; text: string }
  /** The agent is waiting for the client to run one of its tools. */
  | { kind: "tool_call_request"; toolCallId: string; name: string; input: unknown }
  /** The agent stopped waiting for a tool call (interrupted, or it gave up). */
  | { kind: "tool_call_cancelled"; toolCallId: string }
  | { kind: "usage_update"; usage: AgentUsage }
  /** The agent's request to its model failed and is being retried. */
  | {
      kind: "retry";
      attempt: number;
      maxRetries: number;
      delayMs: number;
      error: string;
      status?: number;
    }
  | { kind: "turn_end"; stopReason: AgentStopReason; error?: string }
  /** The session is gone. No update follows this one. */
  | { kind: "session_end"; error?: string };

export type AgentUpdateListener = (update: AgentUpdate) => void;

/** A running conversation with an agent. */
export interface AgentSession {
  readonly id: string;
  /** Send the next user message. Updates arrive through the listener. */
  prompt(text: string): void;
  /** Interrupt the current turn. The session stays usable. */
  cancel(): void;
  /** Answer a `tool_call_request`. */
  resolveToolCall(toolCallId: string, result: AgentToolResult): void;
  /** End the session and free everything it holds. */
  stop(): Promise<void>;
}

/** One kind of agent (Claude Code, and later any ACP agent). */
export interface AgentAdapter {
  readonly info: AgentInfo;
  status(options?: { refresh?: boolean }): Promise<AgentStatus>;
  /**
   * Run the agent's own sign-in. Resolves with the status after it ends.
   * Abort the signal to give up.
   */
  login(options: {
    signal: AbortSignal;
    onUpdate: (update: AgentLoginUpdate) => void;
  }): Promise<AgentStatus>;
  startSession(options: {
    id: string;
    start: AgentStartOptions;
    onUpdate: AgentUpdateListener;
  }): Promise<AgentSession>;
}
