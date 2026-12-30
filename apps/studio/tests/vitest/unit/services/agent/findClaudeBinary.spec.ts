// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import { findClaudeBinary } from "@/services/agent/claude/findClaudeBinary";

describe.skipIf(process.platform === "win32")("findClaudeBinary", () => {
  let tmp: string;

  function executable(...parts: string[]) {
    const file = path.join(tmp, ...parts);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "#!/bin/sh\n", { mode: 0o755 });
    return file;
  }

  const find = (options: Parameters<typeof findClaudeBinary>[0]) =>
    findClaudeBinary({ platform: "linux", homeDir: path.join(tmp, "home"), askLoginShell: false, ...options });

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bks-find-claude-"));
  });

  afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

  it("finds claude on PATH", async () => {
    const file = executable("bin", "claude");
    const env = { PATH: [path.join(tmp, "empty"), path.join(tmp, "bin")].join(path.delimiter) };
    expect(await find({ env })).toBe(file);
  });

  it("finds a native install when PATH does not have it", async () => {
    const file = executable("home", ".local", "bin", "claude");
    expect(await find({ env: { PATH: "" } })).toBe(file);
  });

  it("skips a file that cannot be run", async () => {
    const file = path.join(tmp, "bin", "claude");
    fs.mkdirSync(path.dirname(file));
    fs.writeFileSync(file, "", { mode: 0o644 });
    expect(await find({ env: { PATH: path.join(tmp, "bin") } })).toBeNull();
  });

  it("uses the configured path and nothing else", async () => {
    executable("bin", "claude");
    const configured = executable("custom", "my-claude");
    const env = { PATH: path.join(tmp, "bin") };
    expect(await find({ env, configuredPath: configured })).toBe(configured);
    expect(await find({ env, configuredPath: path.join(tmp, "missing") })).toBeNull();
  });

  it("asks the login shell last", async () => {
    const file = executable("elsewhere", "claude");
    const shell = executable("shell");
    fs.writeFileSync(shell, `#!/bin/sh\necho "welcome back"\necho "${file}"\n`, { mode: 0o755 });
    expect(await find({ env: { PATH: "", SHELL: shell }, askLoginShell: true })).toBe(file);
  });
});
