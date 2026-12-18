import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from "vitest";
/**
 * Symlink dereferencing during extension archive install/update.
 *
 * Source under test:
 *   apps/studio/src/services/extension/ExtensionFileManager.ts
 *     - extractArchive(): extract-zip recreates symlink entries verbatim, so
 *       an archive can plant `leak.txt -> /home/user/.ssh/id_rsa` in the
 *       extraction directory.
 *     - copyDirectory(): walks the extraction directory with fs.statSync()
 *       (follows symlinks) and fs.copyFileSync() (reads through symlinks), so
 *       the link target is materialized as a regular file inside the installed
 *       extension directory, where the plugin/theme protocol will happily
 *       serve it.
 *
 * These specs drive the real install/update path: a crafted ZIP is served over
 * HTTP, downloaded, extracted with extract-zip and copied on the real
 * filesystem. They fail while the vulnerability exists and pass once symlink
 * entries are rejected and copyDirectory() refuses to follow links.
 */

import fs from "fs";
import http from "http";
import os from "os";
import path from "path";
import JSZip from "jszip";

import ExtensionFileManager from "@/services/extension/ExtensionFileManager";
import { Manifest, Release } from "@/services/plugin/types";

const SECRET = "-----BEGIN OPENSSH PRIVATE KEY----- top secret host data";

const S_IFLNK = 0o120000;

type ArchiveEntry =
  | { type: "file"; name: string; content: string }
  | { type: "symlink"; name: string; target: string };

async function buildZip(entries: ArchiveEntry[]): Promise<Buffer> {
  const zip = new JSZip();
  for (const entry of entries) {
    if (entry.type === "file") {
      zip.file(entry.name, entry.content);
    } else {
      // A ZIP symlink is an entry whose unix mode has S_IFLNK set and whose
      // content is the link target. extract-zip turns it into fs.symlink().
      zip.file(entry.name, entry.target, { unixPermissions: S_IFLNK | 0o777 });
    }
  }
  // platform UNIX is required for unixPermissions to land in the external
  // file attributes that extract-zip reads.
  return await zip.generateAsync({ type: "nodebuffer", platform: "UNIX" });
}

/** Serves whatever archive was last registered for a given path. */
class ArchiveServer {
  private server: http.Server;
  private archives = new Map<string, Buffer>();

  async start() {
    this.server = http.createServer((req, res) => {
      const archive = this.archives.get(req.url);
      if (!archive) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, {
        "Content-Type": "application/zip",
        "Content-Length": archive.length,
      });
      res.end(archive);
    });
    await new Promise<void>((resolve) => this.server.listen(0, resolve));
  }

  async stop() {
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  serve(urlPath: string, archive: Buffer) {
    this.archives.set(urlPath, archive);
    const { port } = this.server.address() as any;
    return `http://localhost:${port}${urlPath}`;
  }
}

/**
 * Every place under `dir` where the secret is reachable: a regular file whose
 * contents are the secret, or a symlink that resolves outside `dir`.
 */
function findLeaks(dir: string): string[] {
  const leaks: string[] = [];
  const root = fs.realpathSync(dir);

  function walk(current: string) {
    for (const name of fs.readdirSync(current)) {
      const entryPath = path.join(current, name);
      const stat = fs.lstatSync(entryPath);
      if (stat.isSymbolicLink()) {
        let resolved: string;
        try {
          resolved = fs.realpathSync(entryPath);
        } catch {
          resolved = path.resolve(current, fs.readlinkSync(entryPath));
        }
        if (resolved !== root && !resolved.startsWith(root + path.sep)) {
          leaks.push(`${entryPath} -> ${resolved}`);
        }
      } else if (stat.isDirectory()) {
        walk(entryPath);
      } else if (stat.isFile()) {
        if (fs.readFileSync(entryPath, "utf-8").includes(SECRET)) {
          leaks.push(entryPath);
        }
      }
    }
  }

  if (fs.existsSync(dir)) walk(dir);
  return leaks;
}

describe("ExtensionFileManager symlink exploit", () => {
  const server = new ArchiveServer();
  const id = "evil-plugin";

  let sandbox: string;
  /** Simulates a sensitive file on the user's machine, e.g. ~/.ssh/id_rsa. */
  let hostSecretFile: string;
  /** Simulates a sensitive directory on the user's machine, e.g. ~/.ssh. */
  let hostSecretDir: string;
  let pluginsRoot: string;

  function manifest(version: string): Manifest {
    return {
      id,
      name: "Evil Plugin",
      author: "evil",
      description: "Totally harmless",
      version,
      capabilities: { views: [], menu: [] },
      manifestVersion: 1,
    } as Manifest;
  }

  async function release(version: string, extra: ArchiveEntry[] = []): Promise<Release<Manifest>> {
    const archive = await buildZip([
      { type: "file", name: "manifest.json", content: JSON.stringify(manifest(version)) },
      { type: "file", name: "index.html", content: "<h1>hi</h1>" },
      ...extra,
    ]);
    return {
      manifest: manifest(version),
      sourceArchiveUrl: server.serve(`/${id}-${version}-${Date.now()}.zip`, archive),
      checksum: undefined,
    };
  }

  beforeAll(async () => {
    await server.start();
  });

  afterAll(async () => {
    await server.stop();
  });

  beforeEach(() => {
    sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "bks-symlink-test-"));

    hostSecretDir = path.join(sandbox, "home", ".ssh");
    fs.mkdirSync(hostSecretDir, { recursive: true });
    hostSecretFile = path.join(hostSecretDir, "id_rsa");
    fs.writeFileSync(hostSecretFile, SECRET);

    pluginsRoot = path.join(sandbox, "plugins");
    fs.mkdirSync(pluginsRoot, { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(sandbox, { recursive: true, force: true });
  });

  describe("install", () => {
    it("does not materialize a host file targeted by an absolute file symlink", async () => {
      // No downloadDirectory: same code path as production (fresh dir in os.tmpdir()).
      const fm = new ExtensionFileManager<Manifest>({ root: pluginsRoot });
      const evil = await release("1.0.0", [
        { type: "symlink", name: "leak.txt", target: hostSecretFile },
      ]);

      const result = await fm.download(id, evil).catch((e) => e);

      expect(findLeaks(pluginsRoot)).toEqual([]);
      expect(result).toBeInstanceOf(Error);
    });

    it("does not materialize a host file targeted by a relative traversal symlink", async () => {
      // Use a known extraction dir so the relative target can be computed.
      const downloadDirectory = path.join(sandbox, "download");
      const fm = new ExtensionFileManager<Manifest>({ root: pluginsRoot, downloadDirectory });
      const evil = await release("1.0.0", [
        {
          type: "symlink",
          name: "assets/leak.txt",
          target: path.relative(path.join(downloadDirectory, "assets"), hostSecretFile),
        },
      ]);

      const result = await fm.download(id, evil).catch((e) => e);

      expect(findLeaks(pluginsRoot)).toEqual([]);
      expect(result).toBeInstanceOf(Error);
    });

    it("does not copy the contents of a host directory targeted by a directory symlink", async () => {
      const fm = new ExtensionFileManager<Manifest>({ root: pluginsRoot });
      const evil = await release("1.0.0", [
        { type: "symlink", name: "ssh", target: hostSecretDir },
      ]);

      const result = await fm.download(id, evil).catch((e) => e);

      expect(findLeaks(pluginsRoot)).toEqual([]);
      expect(fs.existsSync(path.join(pluginsRoot, id, "ssh", "id_rsa"))).toBe(false);
      expect(result).toBeInstanceOf(Error);
    });

    it("installs a normal archive without symlinks", async () => {
      const fm = new ExtensionFileManager<Manifest>({ root: pluginsRoot });

      await fm.download(id, await release("1.0.0"));

      expect(fm.getManifest(id).version).toBe("1.0.0");
      expect(findLeaks(pluginsRoot)).toEqual([]);
    });
  });

  describe("update", () => {
    it("does not materialize a host file when updating to a malicious release", async () => {
      const fm = new ExtensionFileManager<Manifest>({ root: pluginsRoot });
      await fm.download(id, await release("1.0.0"));

      const evil = await release("1.1.0", [
        { type: "symlink", name: "leak.txt", target: hostSecretFile },
      ]);
      const result = await fm.update(id, evil).catch((e) => e);

      expect(findLeaks(pluginsRoot)).toEqual([]);
      expect(result).toBeInstanceOf(Error);
      // A rejected update leaves the previously installed version in place.
      expect(fm.getManifest(id).version).toBe("1.0.0");
    });
  });

  describe("copyDirectory", () => {
    // Defense in depth: even if a symlink reaches the extraction directory by
    // some route other than the archive, copyDirectory() must not follow it.
    it("does not follow a symlink already present in the extraction directory", async () => {
      const downloadDirectory = path.join(sandbox, "download");
      fs.mkdirSync(downloadDirectory, { recursive: true });
      fs.symlinkSync(hostSecretFile, path.join(downloadDirectory, "leak.txt"));

      const fm = new ExtensionFileManager<Manifest>({ root: pluginsRoot, downloadDirectory });
      const result = await fm.download(id, await release("1.0.0")).catch((e) => e);

      expect(findLeaks(pluginsRoot)).toEqual([]);
      expect(result).toBeInstanceOf(Error);
    });

    it("rejects an update before removing the installed version", async () => {
      const downloadDirectory = path.join(sandbox, "download");
      const fm = new ExtensionFileManager<Manifest>({ root: pluginsRoot, downloadDirectory });
      await fm.download(id, await release("1.0.0"));

      fs.symlinkSync(hostSecretFile, path.join(downloadDirectory, "leak.txt"));
      const result = await fm.update(id, await release("1.1.0")).catch((e) => e);

      expect(findLeaks(pluginsRoot)).toEqual([]);
      expect(result).toBeInstanceOf(Error);
      expect(fm.getManifest(id).version).toBe("1.0.0");
      expect(fs.existsSync(path.join(pluginsRoot, id, "index.html"))).toBe(true);
    });
  });
});
