import { describe, it, expect, vi, beforeEach } from "vitest";
import fs from "fs";
import path from "path";
import os from "os";
import tmp from "tmp";

// Lazily read via a getter so the value is resolved at call time (after this
// initializes), not when vitest evaluates the mock factory.
let mockDisableSshConfigMatchExec = false;
vi.mock("@/common/bksConfig", () => ({
  __esModule: true,
  default: {
    security: {
      get disableSshConfigMatchExec() {
        return mockDisableSshConfigMatchExec;
      },
    },
  },
}));

import { readSshConfig } from "@/lib/ssh/sshConfigReader";

describe("readSshConfig", () => {
  // ssh-config ownership/permission checks are POSIX-specific (uid + mode bits).
  const itPosix = typeof process.getuid === "function" ? it : it.skip;

  beforeEach(() => {
    mockDisableSshConfigMatchExec = false;
  });

  function writeConfig(content: string): string {
    const tmpFile = tmp.fileSync();
    fs.writeFileSync(tmpFile.name, content, "utf-8");
    // Keep the fixture trusted (owner-only) so the ownership guard doesn't
    // reject it regardless of the test runner's umask.
    fs.chmodSync(tmpFile.name, 0o600);
    return tmpFile.name;
  }

  it("should resolve all fields together", () => {
    const configPath = writeConfig(`
Host production
  HostName db.example.com
  Port 22022
  User admin
  IdentityFile /keys/prod_key`);

    const result = readSshConfig("production", configPath);
    expect(result).toEqual({
      host: "db.example.com",
      port: 22022,
      user: "admin",
      identityFile: "/keys/prod_key",
      identityFiles: ["/keys/prod_key"],
    });
  });

  it("should return just the host when config file does not exist", () => {
    const tmpFile = tmp.fileSync();
    const missing = tmpFile.name + "_nonexistent";
    tmpFile.removeCallback();
    const result = readSshConfig("myserver", missing);
    expect(result).toEqual({ host: "myserver" });
  });

  it("should return just the host when there is no matching entry", () => {
    const configPath = writeConfig(`
Host other-server
  HostName 10.0.0.1
  User admin
  Port 2222`);

    const result = readSshConfig("myserver", configPath);
    expect(result).toEqual({ host: "myserver" });
  });

  it("should resolve IdentityFile with ~ to absolute path", () => {
    const configPath = writeConfig(`
Host myserver
  IdentityFile ~/.ssh/id_ed25519`);

    const result = readSshConfig("myserver", configPath);
    expect(result.identityFile).toBe(
      path.join(os.homedir(), ".ssh", "id_ed25519")
    );
  });

  it("should handle absolute IdentityFile paths without modification", () => {
    const configPath = writeConfig(`
Host myserver
  IdentityFile /etc/ssh/custom_key`);

    const result = readSshConfig("myserver", configPath);
    expect(result.identityFile).toBe("/etc/ssh/custom_key");
  });

  it("returns multiple IdentityFile entries in order", () => {
    const configPath = writeConfig(`
Host myserver
  IdentityFile /keys/a
  IdentityFile /keys/b`);

    const result = readSshConfig("myserver", configPath);
    expect(result.identityFiles).toEqual(["/keys/a", "/keys/b"]);
    expect(result.identityFile).toBe("/keys/a");
  });

  it("parses IdentitiesOnly yes", () => {
    const configPath = writeConfig(`
Host myserver
  IdentityFile /keys/a
  IdentitiesOnly yes`);

    const result = readSshConfig("myserver", configPath);
    expect(result.identitiesOnly).toBe(true);
  });

  it("parses IdentitiesOnly no", () => {
    const configPath = writeConfig(`
Host myserver
  IdentitiesOnly no`);

    const result = readSshConfig("myserver", configPath);
    expect(result.identitiesOnly).toBe(false);
  });

  it("leaves identitiesOnly undefined when the directive is absent", () => {
    const configPath = writeConfig(`
Host myserver
  HostName real.example.com`);

    const result = readSshConfig("myserver", configPath);
    expect(result.identitiesOnly).toBeUndefined();
  });

  // Match rules are evaluated by ssh-config's compute(), but `Match user` /
  // `Match localuser` compare against the user in the compute context. When no
  // username is supplied that defaults to the OS user, so user-based Match
  // blocks never fire. The connection username must be passed through.
  it("applies Match user rules using the supplied ssh username", () => {
    const configPath = writeConfig(`
Host myserver
  HostName real.example.com
Match user deploybot123
  IdentityFile /keys/match_user_key`);

    const result = readSshConfig("myserver", configPath, "deploybot123");
    expect(result.identityFile).toBe("/keys/match_user_key");
    expect(result.identityFiles).toEqual(["/keys/match_user_key"]);
  });

  it("does not apply Match user rules for a different username", () => {
    const configPath = writeConfig(`
Host myserver
  HostName real.example.com
Match user deploybot123
  IdentityFile /keys/match_user_key`);

    const result = readSshConfig("myserver", configPath, "someone-else");
    expect(result.identityFile).toBeUndefined();
  });

  it("still applies Match host rules without a username", () => {
    const configPath = writeConfig(`
Match host myserver
  IdentityFile /keys/match_host_key`);

    const result = readSshConfig("myserver", configPath);
    expect(result.identityFile).toBe("/keys/match_host_key");
  });

  it("skips Match exec sections when [security] disableSshConfigMatchExec is true", () => {
    mockDisableSshConfigMatchExec = true;
    const configPath = writeConfig(`
Host myserver
  HostName real.example.com
  IdentityFile /keys/host_key
Match exec "true"
  IdentityFile /keys/exec_key`);

    const result = readSshConfig("myserver", configPath);
    // Host block still applies; the Match exec block is skipped (its command
    // is never run), so its IdentityFile is not added.
    expect(result.host).toBe("real.example.com");
    expect(result.identityFiles).toEqual(["/keys/host_key"]);
    expect(result.identityFiles).not.toContain("/keys/exec_key");
  });

  it("still applies non-exec Match rules when disableSshConfigMatchExec is true", () => {
    mockDisableSshConfigMatchExec = true;
    const configPath = writeConfig(`
Match host myserver
  IdentityFile /keys/match_host_key`);

    const result = readSshConfig("myserver", configPath);
    expect(result.identityFile).toBe("/keys/match_host_key");
  });

  // `Match exec` runs an arbitrary command via ssh-config's compute(). Mirror
  // OpenSSH: only honour the config if it's owned by the user and not group/
  // world-writable, so an untrusted config can't trigger command execution
  // (or inject any other directive).
  itPosix("ignores the config when it is group/world-writable", () => {
    const configPath = writeConfig(`
Host myserver
  IdentityFile /keys/should_be_ignored`);
    fs.chmodSync(configPath, 0o666);

    const result = readSshConfig("myserver", configPath);
    expect(result.host).toBe("myserver");
    expect(result.identityFile).toBeUndefined();
    expect(result.warnings).toEqual([
      expect.objectContaining({ code: "untrusted" }),
    ]);
  });

  it("warns when the config cannot be parsed", () => {
    const configPath = writeConfig(`Host myserver\n  IdentityFile "unterminated`);

    const result = readSshConfig("myserver", configPath);
    expect(result.warnings).toEqual([
      expect.objectContaining({ code: "invalid" }),
    ]);
  });

  itPosix("reads the config when owner-only and not group/world-writable", () => {
    const configPath = writeConfig(`
Host myserver
  IdentityFile /keys/ok`);
    fs.chmodSync(configPath, 0o600);

    const result = readSshConfig("myserver", configPath);
    expect(result.identityFile).toBe("/keys/ok");
  });

  describe("Include Directive", () => {
    // Include fixtures need sibling files, so they get a directory rather than
    // the standalone tmp file writeConfig() creates.
    function configDir() {
      const dir = tmp.dirSync({ unsafeCleanup: true }).name;
      fs.mkdirSync(path.join(dir, "conf.d"));

      function write(relativePath: string, content: string): string {
        const filePath = path.join(dir, relativePath);
        fs.writeFileSync(filePath, content, "utf-8");
        fs.chmodSync(filePath, 0o600);
        return filePath;
      }

      return { dir, write };
    }

    it("resolves a host defined in an included file", () => {
      const { write } = configDir();
      const included = write(
        "conf.d/work.conf",
        `Host work
  HostName work.example.com
  Port 2222`
      );
      const configPath = write("config", `Include ${included}`);

      const result = readSshConfig("work", configPath);
      expect(result).toEqual({ host: "work.example.com", port: 2222 });
    });

    it("merges every file matched by an Include glob", () => {
      const { dir, write } = configDir();
      write("conf.d/a.conf", `Host alpha\n  HostName alpha.example.com`);
      write("conf.d/b.conf", `Host beta\n  HostName beta.example.com`);
      const configPath = write(
        "config",
        `Include ${path.join(dir, "conf.d", "*.conf")}`
      );

      expect(readSshConfig("alpha", configPath).host).toBe("alpha.example.com");
      expect(readSshConfig("beta", configPath).host).toBe("beta.example.com");
    });

    // The fixture dir is never the cwd, so a cwd-relative lookup matches nothing.
    it("resolves a relative Include against the config's own directory", () => {
      const { write } = configDir();
      write("conf.d/work.conf", `Host work\n  HostName work.example.com`);
      const configPath = write("config", `Include conf.d/*.conf`);

      expect(readSshConfig("work", configPath).host).toBe("work.example.com");
    });

    // ssh_config(5): an Include line may name several files.
    it("includes every path listed on one Include line", () => {
      const { write } = configDir();
      write("conf.d/alpha.conf", `Host alpha\n  HostName alpha.example.com`);
      write("conf.d/beta.conf", `Host beta\n  HostName beta.example.com`);
      const configPath = write(
        "config",
        `Include conf.d/alpha.conf conf.d/beta.conf # work hosts`
      );

      expect(readSshConfig("alpha", configPath).host).toBe("alpha.example.com");
      expect(readSshConfig("beta", configPath).host).toBe("beta.example.com");
    });

    it("includes a quoted path that contains a space", () => {
      const { dir, write } = configDir();
      fs.mkdirSync(path.join(dir, "my hosts"));
      write("my hosts/work.conf", `Host work\n  HostName work.example.com`);
      const configPath = write("config", `Include "my hosts/work.conf"`);

      expect(readSshConfig("work", configPath)).toEqual({
        host: "work.example.com",
      });
    });

    // An untrusted fragment can inject `Match exec` just as the root config can.
    itPosix("ignores an untrusted included file but keeps the rest", () => {
      const { dir, write } = configDir();
      write("conf.d/good.conf", `Host good\n  HostName good.example.com`);
      const bad = write(
        "conf.d/bad.conf",
        `Host bad\n  HostName bad.example.com`
      );
      fs.chmodSync(bad, 0o666);
      const configPath = write(
        "config",
        `Include ${path.join(dir, "conf.d", "*.conf")}`
      );

      const result = readSshConfig("good", configPath);
      expect(result.host).toBe("good.example.com");
      expect(result.warnings).toEqual([
        expect.objectContaining({ code: "untrusted" }),
      ]);
      expect(readSshConfig("bad", configPath).host).toBe("bad");
    });
  });
});
