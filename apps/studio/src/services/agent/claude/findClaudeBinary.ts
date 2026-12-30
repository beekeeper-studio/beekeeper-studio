import fs from "fs";
import os from "os";
import path from "path";
import { execFile } from "child_process";
import rawLog from "@bksLogger";

const log = rawLog.scope("findClaudeBinary");

export interface FindClaudeOptions {
  /** A path set by the user in the app configuration. */
  configuredPath?: string;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  homeDir?: string;
  /** Ask the login shell where `claude` is. Off in tests. */
  askLoginShell?: boolean;
}

const WINDOWS_NAMES = ["claude.exe", "claude.cmd", "claude.bat"];

/**
 * Finds the `claude` executable the person installed. The app never ships or
 * downloads one: the Claude Code that runs is always their own copy.
 *
 * A desktop app does not get the PATH of a terminal (on macOS in
 * particular), so after PATH this looks in the places the installers use and
 * then asks the login shell.
 */
export async function findClaudeBinary(
  options: FindClaudeOptions = {}
): Promise<string | null> {
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const home = options.homeDir ?? os.homedir();
  const names = platform === "win32" ? WINDOWS_NAMES : ["claude"];

  if (options.configuredPath) {
    // A configured path that is wrong is reported, not silently replaced.
    return isExecutableFile(options.configuredPath) ? options.configuredPath : null;
  }

  const pathDirs = (env.PATH ?? env.Path ?? "")
    .split(path.delimiter)
    .filter(Boolean);

  for (const dir of [...pathDirs, ...knownDirs(platform, home, env)]) {
    for (const name of names) {
      const candidate = path.join(dir, name);
      if (isExecutableFile(candidate)) return candidate;
    }
  }

  if (platform !== "win32" && options.askLoginShell !== false) {
    return await askLoginShell(env);
  }

  return null;
}

function knownDirs(
  platform: NodeJS.Platform,
  home: string,
  env: NodeJS.ProcessEnv
): string[] {
  if (platform === "win32") {
    return [
      path.join(home, ".local", "bin"),
      env.APPDATA && path.join(env.APPDATA, "npm"),
    ].filter(Boolean);
  }
  return [
    // Native installer
    path.join(home, ".local", "bin"),
    path.join(home, ".claude", "local"),
    // Homebrew and npm
    "/opt/homebrew/bin",
    "/usr/local/bin",
    path.join(home, ".npm-global", "bin"),
    path.join(home, ".volta", "bin"),
    path.join(home, ".bun", "bin"),
  ];
}

function isExecutableFile(file: string): boolean {
  try {
    if (!fs.statSync(file).isFile()) return false;
    fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** Covers version managers (nvm, mise, asdf) that set PATH in shell startup files. */
function askLoginShell(env: NodeJS.ProcessEnv): Promise<string | null> {
  const shell = env.SHELL;
  if (!shell || !path.isAbsolute(shell)) return Promise.resolve(null);

  return new Promise((resolve) => {
    execFile(
      shell,
      ["-ilc", "command -v claude"],
      { timeout: 5000, env, windowsHide: true },
      (error, stdout) => {
        if (error) {
          log.debug("Login shell did not find claude", error.message);
          return resolve(null);
        }
        // Startup files can print anything, so take the last line that is a file.
        const found = String(stdout)
          .split("\n")
          .map((line) => line.trim())
          .reverse()
          .find((line) => path.isAbsolute(line) && isExecutableFile(line));
        resolve(found ?? null);
      }
    );
  });
}
