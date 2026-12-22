import { context } from "@/handlers/handlerContext";
import { state } from "@/handlers/handlerState";
import type {
  AgentInfo,
  AgentStartOptions,
  AgentStatus,
  AgentToolResult,
} from "@/services/agent";

/** The type of the messages that carry a session's updates to its window. */
export function agentUpdateChannel(sessionId: string) {
  return `agentUpdate/${sessionId}`;
}

export function agentLoginChannel(loginId: string) {
  return `agentLogin/${loginId}`;
}

export interface IAgentHandlers {
  "agent/list": () => Promise<AgentInfo[]>;
  "agent/status": ({ agent, refresh }: { agent: string; refresh?: boolean }) => Promise<AgentStatus>;
  "agent/login": ({ agent, loginId, sId }: { agent: string; loginId: string; sId: string }) => Promise<AgentStatus>;
  "agent/cancelLogin": ({ loginId }: { loginId: string }) => Promise<void>;
  "agent/start": ({ sessionId, options, sId }: { sessionId: string; options: AgentStartOptions; sId: string }) => Promise<void>;
  "agent/prompt": ({ sessionId, text, sId }: { sessionId: string; text: string; sId: string }) => Promise<void>;
  "agent/cancel": ({ sessionId, sId }: { sessionId: string; sId: string }) => Promise<void>;
  "agent/toolResult": ({ sessionId, toolCallId, result, sId }: { sessionId: string; toolCallId: string; result: AgentToolResult; sId: string }) => Promise<void>;
  "agent/stop": ({ sessionId, sId }: { sessionId: string; sId: string }) => Promise<void>;
}

/** Sends to a window that may have closed in the meantime. */
function post(sId: string, type: string, input: unknown) {
  try {
    state(sId).port.postMessage({ type, input });
  } catch {
    // The window is gone. Its sessions are stopped when its state is removed.
  }
}

export const AgentHandlers: IAgentHandlers = {
  "agent/list": async () => {
    return context.agentBridge.list();
  },
  "agent/status": async ({ agent, refresh }) => {
    return await context.agentBridge.status(agent, { refresh });
  },
  "agent/login": async ({ agent, loginId, sId }) => {
    return await context.agentBridge.login(agent, loginId, (update) => {
      post(sId, agentLoginChannel(loginId), update);
    });
  },
  "agent/cancelLogin": async ({ loginId }) => {
    context.agentBridge.cancelLogin(loginId);
  },
  "agent/start": async ({ sessionId, options, sId }) => {
    await context.agentBridge.start({
      sessionId,
      owner: sId,
      start: options,
      onUpdate: (update) => post(sId, agentUpdateChannel(sessionId), update),
    });
  },
  "agent/prompt": async ({ sessionId, text, sId }) => {
    context.agentBridge.prompt(sessionId, sId, text);
  },
  "agent/cancel": async ({ sessionId, sId }) => {
    context.agentBridge.cancel(sessionId, sId);
  },
  "agent/toolResult": async ({ sessionId, toolCallId, result, sId }) => {
    context.agentBridge.resolveToolCall(sessionId, sId, toolCallId, result);
  },
  "agent/stop": async ({ sessionId, sId }) => {
    await context.agentBridge.stop(sessionId, sId);
  },
};
