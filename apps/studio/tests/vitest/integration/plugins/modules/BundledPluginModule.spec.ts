import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import globals from "@/common/globals";
import ExtensionFileManager from "@/services/extension/ExtensionFileManager";
import { Manifest } from "@/services/plugin/types";
import PluginManager from "@/services/plugin/PluginManager";
import { createPluginServer } from "@tests/vitest/integration/plugins/utils/server";
import {
  createFileManager,
  cleanFileManager,
} from "@tests/vitest/integration/plugins/utils/extensionFileManager";
import { MockPluginRepositoryService } from "@tests/vitest/integration/plugins/utils/registry";
import ExtensionRegistry from "@/services/extension/ExtensionRegistry";
import { TestOrmConnection } from "@tests/lib/TestOrmConnection";
import migration from "@/migration/20250529_add_plugin_settings";
import { UserSetting } from "@/common/appdb/models/user_setting";
import fs from "fs";
import path from "path";
import {
  BundledPlugin,
  BundledPluginModule,
} from "@/services/plugin/modules/BundledPluginModule";

function readJson(...paths: string[]) {
  const content = fs.readFileSync(path.join(...paths), { encoding: "utf-8" });
  return JSON.parse(content);
}

function installV0Plugins(fileManager: ExtensionFileManager<Manifest>) {
  const aiShellPath = path.join(
    fileManager.options.root,
    "bks-ai-shell"
  );
  const erDiagramPath = path.join(
    fileManager.options.root,
    "bks-er-diagram"
  );
  fs.cpSync(
    BundledPlugin.resolve("@beekeeperstudio/bks-ai-shell"),
    aiShellPath,
    { recursive: true }
  );
  fs.cpSync(
    BundledPlugin.resolve("@beekeeperstudio/bks-er-diagram"),
    erDiagramPath,
    { recursive: true }
  );
  fs.writeFileSync(
    path.join(aiShellPath, "manifest.json"),
    JSON.stringify({
      ...readJson(aiShellPath, "manifest.json"),
      version: "0.0.0",
    })
  );
  fs.writeFileSync(
    path.join(erDiagramPath, "manifest.json"),
    JSON.stringify({
      ...readJson(erDiagramPath, "manifest.json"),
      version: "0.0.0",
    })
  );
}

describe("BundledPluginModule", () => {
  const server = createPluginServer();
  const repositoryService = new MockPluginRepositoryService(server);
  const registry = new ExtensionRegistry({
    repositoryService,
    registries: globals.plugins.registries,
  });

  let fileManager: ExtensionFileManager<Manifest>;

  function createPluginManager() {
    return new PluginManager({
      fileManager,
      registry,
      appVersion: "9.9.9",
    });
  }

  beforeAll(async () => {
    await TestOrmConnection.connect();
    const runner = TestOrmConnection.connection.connection.createQueryRunner();
    await migration.testRun(runner);
    await runner.release();
  });

  afterAll(async () => {
    await TestOrmConnection.disconnect();
  });

  beforeEach(async () => {
    const setting = await UserSetting.findOneBy({ key: "pluginSettings" });
    setting.userValue = "{}";
    await setting.save();
    fileManager = createFileManager();
  });

  afterEach(() => {
    cleanFileManager(fileManager);
  });

  it("can install plugins manually", async () => {
    // Plugins are detected by a folder containing a manifest.json.
    // Here we copy from node_modules, but any source works.
    fs.cpSync(
      BundledPlugin.resolve("@beekeeperstudio/bks-ai-shell"),
      path.join(fileManager.options.root, "bks-ai-shell"),
      { recursive: true }
    );
    fs.cpSync(
      BundledPlugin.resolve("@beekeeperstudio/bks-er-diagram"),
      path.join(fileManager.options.root, "bks-er-diagram"),
      { recursive: true }
    );

    // Check if the plugins are installed
    const manager = createPluginManager();
    await manager.initialize();
    const plugins = await manager.getPlugins();
    expect(plugins).toHaveLength(2);
    expect(plugins[0].manifest.id).toBe("bks-ai-shell");
    expect(plugins[1].manifest.id).toBe("bks-er-diagram");
  });

  it("ensures bundled plugins are installed", async () => {
    // First initialization - bundled plugins should be copied
    const manager = createPluginManager();
    manager.registerModule(BundledPluginModule);
    await manager.initialize();

    // Verify plugins were installed
    const plugins = await manager.getPlugins();
    expect(plugins).toHaveLength(2);
    expect(plugins[0].manifest.id).toBe("bks-ai-shell");
    expect(plugins[1].manifest.id).toBe("bks-er-diagram");

    // Bundled plugins should NOT be copied again after uninstall
    await manager.uninstallPlugin("bks-ai-shell");
    await manager.uninstallPlugin("bks-er-diagram");
    await expect(manager.getPlugins()).resolves.toHaveLength(0);

    const manager2 = createPluginManager();
    manager2.registerModule(BundledPluginModule);
    await manager2.initialize();
    await expect(manager2.getPlugins()).resolves.toHaveLength(0);
  });

  it("ensures bundled plugins are updated", async () => {
    installV0Plugins(fileManager);

    const bundledAiShell = readJson(
      BundledPlugin.resolve("@beekeeperstudio/bks-ai-shell"),
      "manifest.json"
    );

    const bundledErDiagram = readJson(
      BundledPlugin.resolve("@beekeeperstudio/bks-er-diagram"),
      "manifest.json"
    );

    // Initialize plugin system
    const manager = createPluginManager();
    manager.registerModule(BundledPluginModule);
    await manager.initialize();

    // Verify they're updated
    const updated = await manager.getPlugins();
    expect(updated).toHaveLength(2);
    expect(updated[0].manifest.version).toBe(bundledAiShell.version);
    expect(updated[1].manifest.version).toBe(bundledErDiagram.version);
  });

  describe("verified plugins", () => {
    async function installed() {
      const manager = createPluginManager();
      manager.registerModule(BundledPluginModule);
      await manager.initialize();
      const aiShell = async () =>
        (await manager.getPlugins()).find((p) => p.manifest.id === "bks-ai-shell");
      return { manager, aiShell, dir: path.join(fileManager.options.root, "bks-ai-shell") };
    }

    /** Any file of the plugin other than its manifest. */
    function someFile(dir: string): string {
      const entry = fs
        .readdirSync(dir, { recursive: true, withFileTypes: true })
        .find((e) => e.isFile() && e.name !== "manifest.json");
      return path.join(entry.parentPath, entry.name);
    }

    it("verifies a bundled plugin whose files are the ones that ship with the app", async () => {
      const { manager } = await installed();
      const plugins = await manager.getPlugins();
      expect(plugins.map((p) => [p.manifest.id, p.origin, p.verified])).toEqual([
        ["bks-ai-shell", "bundled", true],
        ["bks-er-diagram", "bundled", true],
      ]);
    });

    it("does not verify a bundled plugin after one of its files changed", async () => {
      const { aiShell, dir } = await installed();
      fs.appendFileSync(someFile(dir), "\n// changed");

      expect(await aiShell()).toMatchObject({ origin: "bundled", verified: false });
    });

    it("does not verify a bundled plugin with a file added", async () => {
      const { aiShell, dir } = await installed();
      fs.writeFileSync(path.join(dir, "extra.js"), "// added");

      expect(await aiShell()).toMatchObject({ origin: "bundled", verified: false });
    });

    it("does not verify a bundled plugin with a file missing", async () => {
      const { aiShell, dir } = await installed();
      fs.rmSync(someFile(dir));

      expect(await aiShell()).toMatchObject({ origin: "bundled", verified: false });
    });

    it("does not verify another plugin that was put in a bundled plugin's folder", async () => {
      const { aiShell, dir } = await installed();
      const manifest = readJson(dir, "manifest.json");
      fs.rmSync(dir, { recursive: true });
      fs.mkdirSync(dir);
      fs.writeFileSync(
        path.join(dir, "manifest.json"),
        JSON.stringify({ ...manifest, version: "99.0.0" })
      );

      // The id still makes it "bundled", which is why that is not enough.
      expect(await aiShell()).toMatchObject({ origin: "bundled", verified: false });
    });

    it("leaves plugins that do not ship with the app unmarked", async () => {
      const manager = createPluginManager();
      manager.registerModule(BundledPluginModule);
      await manager.initialize();
      const dir = path.join(fileManager.options.root, "someone-elses-plugin");
      fs.cpSync(path.join(fileManager.options.root, "bks-er-diagram"), dir, { recursive: true });
      fs.writeFileSync(
        path.join(dir, "manifest.json"),
        JSON.stringify({ ...readJson(dir, "manifest.json"), id: "someone-elses-plugin" })
      );

      const manager2 = createPluginManager();
      manager2.registerModule(BundledPluginModule);
      await manager2.initialize();
      const plugin = (await manager2.getPlugins()).find(
        (p) => p.manifest.id === "someone-elses-plugin"
      );
      expect(plugin.origin).toBe("unlisted");
      expect(plugin.verified).toBeUndefined();
    });
  });

  describe("reserved ids", () => {
    async function beforeInstall(pluginId: string, origin: string | null) {
      const manager = createPluginManager();
      manager.registerModule(BundledPluginModule);
      await manager.initialize();
      const findEntry = vi.spyOn(manager.registry, "findEntry");
      if (origin) {
        findEntry.mockResolvedValue({ id: pluginId, origin } as any);
      } else {
        findEntry.mockRejectedValue(new Error("not found"));
      }
      try {
        await (manager as any).callHook("before-install-plugin", pluginId);
      } finally {
        findEntry.mockRestore();
      }
    }

    it("refuses to install over a bundled plugin from a registry that is not the official one", async () => {
      await expect(beforeInstall("bks-ai-shell", "community")).rejects.toThrow(
        "can only be installed from the official plugin list"
      );
      await expect(beforeInstall("bks-er-diagram", "custom")).rejects.toThrow(
        "can only be installed from the official plugin list"
      );
    });

    it("lets the official registry update a bundled plugin", async () => {
      await expect(beforeInstall("bks-ai-shell", "official")).resolves.toBeUndefined();
    });

    it("does not get in the way of other plugins", async () => {
      await expect(beforeInstall("someone-elses-plugin", "community")).resolves.toBeUndefined();
      await expect(beforeInstall("bks-ai-shell", null)).resolves.toBeUndefined();
    });
  });
});
