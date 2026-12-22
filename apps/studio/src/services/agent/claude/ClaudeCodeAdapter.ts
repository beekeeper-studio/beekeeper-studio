import path from "path";
import rawLog from "@bksLogger";
import type {
  AgentAdapter,
  AgentInfo,
  AgentLoginUpdate,
  AgentSession,
  AgentStartOptions,
  AgentStatus,
  AgentUpdateListener,
} from "../types";
import type { LoopbackMcpServer } from "../mcp/LoopbackMcpServer";
import {
  ClaudeCodeSession,
  spawnClaude,
  type ClaudeCodeSessionOptions,
} from "./ClaudeCodeSession";
import { findClaudeBinary } from "./findClaudeBinary";

const log = rawLog.scope("ClaudeCodeAdapter");

const COMMAND_TIMEOUT_MS = 20_000;
/** Sign-in happens in a browser, so it gets a while. */
const LOGIN_TIMEOUT_MS = 10 * 60_000;
const SIGN_IN_HOSTS = ["claude.ai", "claude.com", "anthropic.com"];

export interface ClaudeCodeAdapterOptions {
  mcpServer: LoopbackMcpServer;
  /** Where session directories are made. */
  sessionsDirectory: string;
  /** A path to `claude` set in the app configuration. */
  configuredPath?: string;
  /** Set when this build cannot run programs outside its sandbox. */
  unsupportedReason?: string;
  env?: NodeJS.ProcessEnv;
  /** For tests: replaces the search for the executable. */
  findBinary?: () => Promise<string | null>;
  /** For tests. */
  spawnProcess?: ClaudeCodeSessionOptions["spawnProcess"];
}

/**
 * Runs the Claude Code that is installed on this computer.
 *
 * The app starts the person's own, unmodified `claude` and lets it sign in
 * by itself. It never offers a Claude login of its own and never reads,
 * stores or passes on a Claude credential: `claude auth login` opens the
 * browser, and Claude Code keeps what it gets.
 */
export class ClaudeCodeAdapter implements AgentAdapter {
  readonly info: AgentInfo = {
    id: "claude-code",
    name: "Claude Code",
    // Aliases, which Claude Code resolves to the current model of each
    // family, so new models need no change here.
    models: [
      { id: "default", name: "Default" },
      { id: "opus", name: "Opus" },
      { id: "sonnet", name: "Sonnet" },
      { id: "haiku", name: "Haiku" },
      { id: "fable", name: "Fable" },
    ],
  };

  private executable: string | null = null;

  constructor(private readonly options: ClaudeCodeAdapterOptions) {}

  private get env(): NodeJS.ProcessEnv {
    return this.options.env ?? process.env;
  }

  async status(options: { refresh?: boolean } = {}): Promise<AgentStatus> {
    const agent = this.info.id;
    if (this.options.unsupportedReason) {
      return { agent, availability: "unsupported", message: this.options.unsupportedReason };
    }

    const executable = await this.findExecutable(options.refresh);
    if (!executable) {
      return {
        agent,
        availability: "not_installed",
        message: this.options.configuredPath
          ? `No executable at ${this.options.configuredPath}`
          : undefined,
      };
    }

    try {
      const [version, auth] = await Promise.all([
        this.run(executable, ["--version"]),
        this.run(executable, ["auth", "status"]),
      ]);
      const status: AgentStatus = {
        agent,
        availability: "signed_out",
        executablePath: executable,
        version: /\d+\.\d+\.\d+[^\s]*/.exec(version.stdout)?.[0],
      };

      // Exits with 1 when signed out, and prints the same JSON either way.
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(auth.stdout);
      } catch {
        return {
          ...status,
          availability: "error",
          message:
            "This version of Claude Code cannot report its sign-in status. Update Claude Code and check again.",
        };
      }

      if (parsed.loggedIn === true) status.availability = "ready";
      status.authMethod = str(parsed.authMethod);
      const account = {
        email: str(parsed.email),
        organization: str(parsed.orgName),
        plan: str(parsed.subscriptionType),
      };
      if (account.email || account.organization || account.plan) {
        status.account = account;
      }
      return status;
    } catch (e) {
      log.warn("Could not get the status of Claude Code", e);
      return {
        agent,
        availability: "error",
        executablePath: executable,
        message: e instanceof Error ? e.message : String(e),
      };
    }
  }

  async login(options: {
    signal: AbortSignal;
    onUpdate: (update: AgentLoginUpdate) => void;
  }): Promise<AgentStatus> {
    const executable = await this.findExecutable(true);
    if (!executable) return this.status();

    await new Promise<void>((resolve) => {
      // Claude Code opens the browser and waits for it by itself.
      const child = spawnClaude(executable, ["auth", "login"], {
        env: this.env,
        spawnProcess: this.options.spawnProcess,
      });
      let output = "";
      let urlSent = false;

      const finish = () => {
        clearTimeout(timer);
        options.signal.removeEventListener("abort", abort);
        resolve();
      };
      const abort = () => child.kill();
      const timer = setTimeout(abort, LOGIN_TIMEOUT_MS);
      options.signal.addEventListener("abort", abort);
      if (options.signal.aborted) abort();

      child.stdout?.setEncoding("utf8");
      child.stdout?.on("data", (data: string) => {
        if (urlSent) return;
        output = (output + data).slice(-8000);
        const url = findSignInUrl(output);
        if (url) {
          urlSent = true;
          options.onUpdate({ url });
        }
      });
      child.stderr?.resume();
      child.on("error", (e) => {
        log.warn("Could not start the Claude Code sign-in", e);
        finish();
      });
      child.on("exit", finish);
    });

    return this.status();
  }

  async startSession(options: {
    id: string;
    start: AgentStartOptions;
    onUpdate: AgentUpdateListener;
  }): Promise<AgentSession> {
    const executable = await this.findExecutable();
    if (!executable) {
      throw new Error("Claude Code is not installed.");
    }
    if (!/^[A-Za-z0-9-]+$/.test(options.id)) {
      throw new Error("Invalid session id.");
    }
    const session = new ClaudeCodeSession({
      id: options.id,
      executable,
      // Absolute, because Claude Code runs inside this folder and is told
      // where its files are.
      directory: path.resolve(this.options.sessionsDirectory, options.id),
      start: options.start,
      mcpServer: this.options.mcpServer,
      onUpdate: options.onUpdate,
      env: this.env,
      spawnProcess: this.options.spawnProcess,
    });
    await session.start();
    return session;
  }

  private async findExecutable(refresh = false): Promise<string | null> {
    if (this.options.unsupportedReason) return null;
    if (!this.executable || refresh) {
      this.executable = this.options.findBinary
        ? await this.options.findBinary()
        : await findClaudeBinary({
            configuredPath: this.options.configuredPath,
            env: this.env,
          });
    }
    return this.executable;
  }

  /** Runs a short command and returns what it printed, whatever its exit code. */
  private run(executable: string, args: string[]): Promise<{ stdout: string; code: number | null }> {
    return new Promise((resolve, reject) => {
      const child = spawnClaude(executable, args, {
        env: this.env,
        spawnProcess: this.options.spawnProcess,
      });
      let stdout = "";
      const timer = setTimeout(() => {
        child.kill();
        reject(new Error(`claude ${args.join(" ")} did not finish in time.`));
      }, COMMAND_TIMEOUT_MS);
      child.stdin?.end();
      child.stdout?.setEncoding("utf8");
      child.stdout?.on("data", (data: string) => (stdout += data));
      child.stderr?.resume();
      child.on("error", (e) => {
        clearTimeout(timer);
        reject(e);
      });
      child.on("exit", (code) => {
        clearTimeout(timer);
        resolve({ stdout, code });
      });
    });
  }
}

/**
 * Only a sign-in page of Anthropic is passed on, never an arbitrary link.
 * The link has to be followed by the end of its line: output arrives in
 * pieces, and a piece can end in the middle of the link.
 */
export function findSignInUrl(output: string): string | undefined {
  for (const match of output.matchAll(/https:\/\/[^\s"'<>]+(?=\s)/g)) {
    try {
      const url = new URL(match[0]);
      const host = url.hostname.toLowerCase();
      if (SIGN_IN_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) {
        return url.toString();
      }
    } catch {
      // Not a URL after all.
    }
  }
  return undefined;
}

function str(value: unknown): string | undefined {
  return typeof value === "string" && value ? value : undefined;
}
