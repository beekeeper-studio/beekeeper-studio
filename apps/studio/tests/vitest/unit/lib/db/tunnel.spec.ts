import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
// Regression tests for https://github.com/beekeeper-studio/beekeeper-studio/issues/4193
// SSH agent mode must not attempt to read a private key file from disk.

import type { IDbConnectionServerConfig, IDbConnectionServerSSHConfig } from "@/lib/db/types";
import fs from "fs";
import os from "os";
import path from "path";

const { mockReadFileSync, mockSshConnectionForward, mockSshConnectionCtor } = vi.hoisted(() => ({
  mockReadFileSync: vi.fn(),
  mockSshConnectionForward: vi.fn().mockResolvedValue({}),
  mockSshConnectionCtor: vi.fn(),
}));
let lastSshConfig: any;

// A real, unencrypted ed25519 private key. Agent mode now validates identity
// files with ssh2's parseKey (isUsablePrivateKey) and skips anything unparseable, so
// the buffer returned for an accepted key must actually parse. See tunnel.ts.
const VALID_KEY = Buffer.from(
  [
    "-----BEGIN OPENSSH PRIVATE KEY-----",
    "b3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQAAAAAAAAABAAAAMwAAAAtzc2gtZW",
    "QyNTUxOQAAACBY86eOOX4ODJ4v/x6h/LiJ/3GyKEJt4DwXoA9o5GDhzQAAAJAlAC4fJQAu",
    "HwAAAAtzc2gtZWQyNTUxOQAAACBY86eOOX4ODJ4v/x6h/LiJ/3GyKEJt4DwXoA9o5GDhzQ",
    "AAAEBWkR2A+4+w8egvJcxeXHXcrlpXwq2/zowS4xn4wmItt1jzp445fg4Mni//HqH8uIn/",
    "cbIoQm3gPBegD2jkYOHNAAAAC3R1bm5lbC10ZXN0AQI=",
    "-----END OPENSSH PRIVATE KEY-----",
    "",
  ].join("\n")
);

const SECOND_VALID_KEY = Buffer.from(
  [
    "-----BEGIN OPENSSH PRIVATE KEY-----",
    "b3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQAAAAAAAAABAAAAMwAAAAtzc2gtZW",
    "QyNTUxOQAAACC2lG8CqrSQ9fwwMqlCJXUPF1f0LhqVGwH6WFirTq/a2gAAAJhTilfNU4pX",
    "zQAAAAtzc2gtZWQyNTUxOQAAACC2lG8CqrSQ9fwwMqlCJXUPF1f0LhqVGwH6WFirTq/a2g",
    "AAAEB2Vg3yl/zjO5cnzVAtDwaYOijKRftatbamaYMey2PL/LaUbwKqtJD1/DAyqUIldQ8X",
    "V/QuGpUbAfpYWKtOr9raAAAAEGJrcy10ZXN0LWZpeHR1cmUBAgMEBQ==",
    "-----END OPENSSH PRIVATE KEY-----",
    "",
  ].join("\n")
);

vi.mock("fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("fs")>();
  const readFileSync = (...args: any[]) => mockReadFileSync(...args);
  return { ...actual, default: { ...actual, readFileSync }, readFileSync };
});

vi.mock("@/vendor/node-ssh-forward/index", () => ({
  SSHConnection: class {
    constructor(opts: any) {
      lastSshConfig = opts;
      mockSshConnectionCtor(opts);
    }
    forward = mockSshConnectionForward;
  },
}));

vi.mock("portfinder", () => ({
  __esModule: true,
  default: { getPortPromise: vi.fn().mockResolvedValue(12345) },
  getPortPromise: vi.fn().mockResolvedValue(12345),
}));

vi.mock("@/common/platform_info", () => ({
  __esModule: true,
  default: { sshAuthSock: "/tmp/test-agent.sock" },
}));

vi.mock("@bksLogger", () => ({
  __esModule: true,
  default: {
    scope: () => ({
      warn: vi.fn(),
      info: vi.fn(),
      debug: vi.fn(),
      error: vi.fn(),
    }),
  },
}));

vi.mock("@/handlers/utils", () => ({
  resolveHomePathToAbsolute: (p: string) => p,
}));

import connectTunnel from "@/lib/db/tunnel";

function buildSsh(overrides: Partial<IDbConnectionServerSSHConfig> = {}): IDbConnectionServerSSHConfig {
  return {
    host: "remote.example.com",
    port: 22,
    user: "admin",
    password: null,
    privateKey: null,
    passphrase: null,
    bastionHost: null,
    bastionPort: null,
    bastionUser: null,
    bastionPassword: null,
    bastionPrivateKey: null,
    bastionPassphrase: null,
    bastionMode: null,
    keepaliveInterval: 0,
    useAgent: false,
    ...overrides,
  };
}

function buildConfig(ssh: IDbConnectionServerSSHConfig): IDbConnectionServerConfig {
  return {
    client: "postgresql" as any,
    host: "127.0.0.1",
    port: 5432,
    domain: null,
    socketPath: null,
    socketPathEnabled: false,
    user: "user",
    osUser: "user",
    password: null,
    ssh,
    sslCaFile: null,
    sslCertFile: null,
    sslKeyFile: null,
    sslRejectUnauthorized: false,
    ssl: false,
    readOnlyMode: false,
  } as IDbConnectionServerConfig;
}

describe("connectTunnel SSH agent handling (#4193)", () => {
  beforeEach(() => {
    mockReadFileSync.mockReset();
    mockSshConnectionCtor.mockReset();
    lastSshConfig = undefined;
    // Default: pretend any file read succeeds, returning a buffer.
    mockReadFileSync.mockReturnValue(Buffer.from("KEY"));
  });

  it("reads the private key file when useAgent is false and privateKey is set", async () => {
    const ssh = buildSsh({
      useAgent: false,
      privateKey: "/keys/keyfile",
    });

    await connectTunnel(buildConfig(ssh));

    expect(mockReadFileSync).toHaveBeenCalledTimes(1);
    expect(mockReadFileSync.mock.calls[0][0]).toContain("/keys/keyfile");
    expect(lastSshConfig.privateKey).toEqual(Buffer.from("KEY"));
  });

  it("reads the bastion private key file when bastionMode is 'keyfile'", async () => {
    const ssh = buildSsh({
      bastionHost: "bastion.example.com",
      bastionMode: "keyfile",
      bastionPrivateKey: "/keys/bastion_key",
    });

    await connectTunnel(buildConfig(ssh));

    expect(mockReadFileSync).toHaveBeenCalledTimes(1);
    expect(mockReadFileSync.mock.calls[0][0]).toContain("/keys/bastion_key");
  });

  // Regression for https://github.com/beekeeper-studio/beekeeper-studio/issues/4366
  // Automatic (agent) mode must skip ~/.ssh/config IdentityFile entries it can't
  // read, mirroring ssh(1), instead of throwing and aborting the connection.
  it("agent mode skips a missing IdentityFile and reads the next existing one (#4366)", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bks-tunnel-4366-"));
    const goodKey = path.join(dir, "id_ed25519");
    fs.writeFileSync(goodKey, "PRIVATE KEY DATA");
    const badKey = path.join(dir, "missing_key");

    // Agent mode validates each candidate with parseKey before using it, so the
    // accepted key must be a real, parseable key.
    mockReadFileSync.mockReturnValue(VALID_KEY);

    // connection-provider copies the first IdentityFile into privateKey and
    // passes the full ordered list as identityFiles.
    const ssh = buildSsh({
      useAgent: true,
      privateKey: badKey,
      identityFiles: [badKey, goodKey],
      identitiesOnly: false,
    });

    await connectTunnel(buildConfig(ssh));

    // The missing entry is skipped entirely (never read). The existing key is
    // read twice: once by isUsablePrivateKey to validate it, once to load its bytes.
    expect(mockReadFileSync).toHaveBeenCalledTimes(2);
    expect(mockReadFileSync.mock.calls.every((c) => String(c[0]).includes(goodKey))).toBe(true);
    expect(mockReadFileSync.mock.calls.every((c) => !String(c[0]).includes("missing_key"))).toBe(true);
    expect(lastSshConfig.privateKey).toEqual(VALID_KEY);
    expect(lastSshConfig.authHandler).toEqual(["none", "agent", "publickey"]);

    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("agent mode does not throw when the only IdentityFile is missing (#4366)", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bks-tunnel-4366b-"));
    const badKey = path.join(dir, "missing_key");

    const ssh = buildSsh({
      useAgent: true,
      privateKey: badKey,
      identityFiles: [badKey],
      identitiesOnly: false,
    });

    // Must resolve (fall back to the agent) rather than reject with ENOENT.
    await expect(connectTunnel(buildConfig(ssh))).resolves.toBeDefined();
    expect(mockReadFileSync.mock.calls.every((c) => !String(c[0]).includes("missing_key"))).toBe(true);

    fs.rmSync(dir, { recursive: true, force: true });
  });

  describe("with several usable keys", () => {
    let home: string;

    beforeEach(() => {
      home = fs.mkdtempSync(path.join(os.tmpdir(), "bks-tunnel-keys-"));
      fs.mkdirSync(path.join(home, ".ssh"));
      vi.spyOn(os, "homedir").mockReturnValue(home);
      mockReadFileSync.mockImplementation((file) =>
        String(file).endsWith("id_ed25519") ? VALID_KEY : SECOND_VALID_KEY
      );
    });

    afterEach(() => {
      vi.restoreAllMocks();
      fs.rmSync(home, { recursive: true, force: true });
    });

    function addKey(name: string): string {
      const file = path.join(home, ".ssh", name);
      fs.writeFileSync(file, "PRIVATE KEY DATA");
      return file;
    }

    it("agent mode offers every IdentityFile in order (#4366)", async () => {
      const identityFiles = [addKey("work_key"), addKey("id_ed25519")];

      await connectTunnel(buildConfig(buildSsh({ useAgent: true, identityFiles })));

      expect(lastSshConfig.privateKey).toEqual(SECOND_VALID_KEY);
      expect(lastSshConfig.additionalPrivateKeys).toEqual([VALID_KEY]);
    });

    it("agent mode offers every default key when the config names none (#4366)", async () => {
      addKey("id_rsa");
      addKey("id_ed25519");

      await connectTunnel(buildConfig(buildSsh({ useAgent: true })));

      expect(lastSshConfig.privateKey).toEqual(VALID_KEY);
      expect(lastSshConfig.additionalPrivateKeys).toEqual([SECOND_VALID_KEY]);
    });

    it("agent mode offers every bastion IdentityFile in order (#4366)", async () => {
      const bastionIdentityFiles = [addKey("work_key"), addKey("id_ed25519")];

      await connectTunnel(buildConfig(buildSsh({
        bastionHost: "bastion.example.com",
        bastionMode: "agent",
        bastionIdentityFiles,
      })));

      expect(lastSshConfig.bastionPrivateKey).toEqual(SECOND_VALID_KEY);
      expect(lastSshConfig.bastionAdditionalPrivateKeys).toEqual([VALID_KEY]);
    });

    it("keyfile mode offers only the chosen key", async () => {
      const privateKey = addKey("work_key");
      addKey("id_ed25519");

      await connectTunnel(buildConfig(buildSsh({ useAgent: false, privateKey })));

      expect(lastSshConfig.privateKey).toEqual(SECOND_VALID_KEY);
      expect(lastSshConfig.additionalPrivateKeys).toEqual([]);
    });
  });
});
