import fs from "fs";
import path from "path";
import * as childProcess from "child_process";

export interface ProcessInfo {
  pid: number;
  ppid: number;
  /** Executable name, without directory or .exe. */
  name: string;
  /** Full command line, when the platform exposes it. */
  args: string;
}

const MAX_DEPTH = 12;

const SHELLS = new Set([
  "sh",
  "bash",
  "zsh",
  "fish",
  "dash",
  "ksh",
  "mksh",
  "tcsh",
  "csh",
  "nu",
  "elvish",
  "xonsh",
  "pwsh",
  "powershell",
  "cmd",
]);

// Processes that only start other processes; the caller is further up.
const LAUNCHERS = new Set([
  "env",
  "sudo",
  "doas",
  "timeout",
  "nice",
  "nohup",
  "time",
  "xargs",
  "script",
  "node",
  "npx",
  "npm",
  "pnpm",
  "yarn",
  "bun",
  "deno",
  "cross-env",
  "electron",
  "beekeeper-studio",
  "beekeeper studio",
]);

// Reaching one of these means there is nothing more specific above.
const ROOTS = new Set([
  "systemd",
  "init",
  "launchd",
  "explorer",
  "services",
  "wininit",
  "login",
  "sshd",
]);

/** The process and its parents, nearest first. */
export function listProcessAncestry(pid: number): ProcessInfo[] {
  const byId = processReader();
  const ancestors: ProcessInfo[] = [];
  let current = pid;
  for (let depth = 0; depth < MAX_DEPTH && current > 1; depth++) {
    const info = byId(current);
    if (!info) {
      break;
    }
    ancestors.push(info);
    current = info.ppid;
  }
  return ancestors;
}

/**
 * The first ancestor that names who ran bks: a coding agent, an editor or a
 * terminal. Shells and launchers are skipped; if nothing else turns up, the
 * shell is the answer.
 */
export function findBksProcess(ancestors: ProcessInfo[]): ProcessInfo | null {
  let shell: ProcessInfo | null = null;
  for (const process of ancestors) {
    const name = normalize(process.name);
    if (!name || ROOTS.has(name)) {
      break;
    }

    // A script run as ./report.sh is named after the script, but its executable is the shell.
    if (SHELLS.has(name) || SHELLS.has(normalize(process.args.split(" ")[0] || ""))) {
      shell = shell ?? { ...process, name };
      continue;
    }

    if (LAUNCHERS.has(name)) {
      continue;
    }

    return { ...process, name: path.basename(process.name.trim()) };
  }

  return shell;
}

function normalize(name: string): string {
  // tmux names its server process "tmux: server".
  return path
    .basename(name.trim())
    .replace(/\.exe$/i, "")
    .replace(/:.*$/, "")
    .toLowerCase();
}

function processReader(): (pid: number) => ProcessInfo | null {
  if (process.platform === "win32") {
    const all = windowsProcesses();
    return (pid) => all.get(pid) ?? null;
  }
  if (process.platform === "linux") {
    return linuxProcess;
  }
  return macProcess;
}

function linuxProcess(pid: number): ProcessInfo | null {
  try {
    const stat = fs.readFileSync(`/proc/${pid}/stat`, "utf8");
    // The name sits in parentheses and may itself contain spaces or parentheses.
    const close = stat.lastIndexOf(")");
    const name = stat.slice(stat.indexOf("(") + 1, close);
    const ppid = Number(stat.slice(close + 2).split(" ")[1]);
    let args = "";
    try {
      args = fs
        .readFileSync(`/proc/${pid}/cmdline`, "utf8")
        .split("\0")
        .join(" ");
    } catch {
      // not readable for every process
    }
    // Some programs retitle themselves ("npm exec tsx /path"); the executable is the first word then.
    const executable = /[\s/]/.test(name) && args ? args.split(" ")[0] : name;
    return { pid, ppid, name: executable, args };
  } catch {
    return null;
  }
}

function macProcess(pid: number): ProcessInfo | null {
  try {
    const out = childProcess.execFileSync(
      "ps",
      ["-o", "ppid=", "-o", "comm=", "-p", String(pid)],
      {
        encoding: "utf8",
        timeout: 1000,
      },
    ).trim();
    const match = out.match(/^(\d+)\s+(.*)$/);
    if (!match) {
      return null;
    }
    let args = "";
    try {
      args = childProcess.execFileSync("ps", ["-o", "args=", "-p", String(pid)], {
        encoding: "utf8",
        timeout: 1000,
      }).trim();
    } catch {
      // the name alone will do
    }
    return { pid, ppid: Number(match[1]), name: match[2], args };
  } catch {
    return null;
  }
}

function windowsProcesses(): Map<number, ProcessInfo> {
  const processes = new Map<number, ProcessInfo>();
  try {
    const out = childProcess.execFileSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId)`t$($_.ParentProcessId)`t$($_.Name)`t$($_.CommandLine)" }',
      ],
      { encoding: "utf8", timeout: 5000, windowsHide: true },
    );
    for (const line of out.split(/\r?\n/)) {
      const [pid, ppid, name, args = ""] = line.split("\t");
      if (pid) {
        processes.set(Number(pid), {
          pid: Number(pid),
          ppid: Number(ppid),
          name,
          args,
        });
      }
    }
  } catch {
    // no ancestry, no name
  }
  return processes;
}
