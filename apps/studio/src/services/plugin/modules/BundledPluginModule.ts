import path from "path";
import fs from "fs";
import crypto from "crypto";
import semver from "semver";
import rawLog from "@bksLogger";
import platformInfo from "@/common/platform_info";
import globals from "@/common/globals";
import { PluginModule, type PluginModuleOptions } from "./PluginModule";
import type PluginManager from "@/services/plugin/PluginManager";
import type { Manifest, PluginSnapshot } from "@/services/plugin/types";
import { PluginSystemError } from "@/lib/errors";

const log = rawLog.scope("BundledPluginModule");

/**
 * A plugin system module that copies bundled plugins from node_modules (dev)
 * or extraResources (prod) to the user's plugins directory on first launch.
 *
 * It also marks which installed plugins are *verified*: byte for byte the
 * copy that ships with this build of the app. A plugin's id alone says
 * nothing about who wrote the files in its folder, so anything that should be
 * reserved for the app's own plugins checks `verified`, not the id.
 *
 * @example
 *
 * ```ts
 * const manager = new PluginManager();
 * manager.registerModule(BundledPluginModule);
 * await manager.initialize();
 * ```
 **/
export class BundledPluginModule extends PluginModule {
  constructor(options: PluginModuleOptions) {
    super(options);

    this.hook("before-initialize", this.installBundledPlugins);
    this.hook("before-install-plugin", this.guardBundledIds);
    this.hook("plugin-snapshots", this.markVerified);
  }

  /**
   * The ids of bundled plugins are reserved. Only the official registry can
   * install or update over one, so a plugin from another registry cannot
   * take the place of a bundled plugin by using its id.
   */
  private async guardBundledIds(pluginId: string) {
    if (!globals.plugins.ensureInstalled.some(({ id }) => id === pluginId)) {
      return;
    }
    let entry: Awaited<ReturnType<typeof this.manager.registry.findEntry>>;
    try {
      entry = await this.manager.registry.findEntry(pluginId);
    } catch {
      // In no registry at all. The install fails by itself with that reason.
      return;
    }
    if (entry.origin !== "official") {
      throw new PluginSystemError(
        "PLUGIN_NOT_SUPPORTED",
        `"${pluginId}" ships with Beekeeper Studio and can only be installed from the official plugin list.`
      );
    }
  }

  private markVerified(snapshots: PluginSnapshot[]): PluginSnapshot[] {
    return snapshots.map((snapshot) => {
      const bundled = globals.plugins.ensureInstalled.find(
        ({ id }) => id === snapshot.manifest.id
      );
      if (!bundled) return snapshot;
      try {
        const plugin = new BundledPlugin(this.manager, bundled.pkg);
        return { ...snapshot, verified: plugin.isVerified() };
      } catch (e) {
        log.error(`Error verifying plugin ${snapshot.manifest.id}`, e);
        return { ...snapshot, verified: false };
      }
    });
  }

  private async installBundledPlugins() {
    this.makePluginsDir();

    for (const { pkg } of globals.plugins.ensureInstalled) {
      try {
        await this.ensureInstalled(pkg);
      } catch (e) {
        log.error(`Error installing plugin ${pkg}`, e);
      }
    }
  }

  private makePluginsDir() {
    const pluginsDirectory = this.manager.fileManager.options.root;
    if (!fs.existsSync(pluginsDirectory)) {
      fs.mkdirSync(pluginsDirectory, { recursive: true });
    }
  }

  /**
   * Install a bundled plugin, or update it if the bundled copy is newer.
   *
   * @param pkg Package name (e.g., "@beekeeperstudio/bks-ai-shell")
   */
  private async ensureInstalled(pkg: string) {
    log.info(`Resolving ${pkg}`);

    const plugin = new BundledPlugin(this.manager, pkg);

    if (plugin.isUninstalledByUser()) {
      // Uninstalled by the user, so don't bring it back.
      return;
    }

    if (!plugin.isInstalled()) {
      return await plugin.install();
    }

    if (plugin.isUpdateAvailable()) {
      await plugin.update();
    }
  }
}

/** Content hashes of the files that ship with the app, which cannot change while it runs. */
const sourceDigests = new Map<string, Map<string, string>>();

/** Maps every file under `dir` (by its relative path) to the SHA-256 of its content. */
function digestDirectory(dir: string): Map<string, string> {
  const digests = new Map<string, string>();
  const walk = (current: string) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else {
        // A link, or anything else that is not a plain file, never matches.
        const digest = entry.isFile()
          ? crypto.createHash("sha256").update(fs.readFileSync(full)).digest("hex")
          : `not-a-file:${full}`;
        digests.set(path.relative(dir, full).split(path.sep).join("/"), digest);
      }
    }
  };
  walk(dir);
  return digests;
}

export class BundledPlugin {
  private readonly sourceManifest: Manifest;
  private readonly sourceDir: string;
  private readonly targetDir: string;

  /** @param pkg Package name (e.g., "@beekeeperstudio/bks-ai-shell") */
  constructor(private readonly manager: PluginManager, pkg: string) {
    const sourceDir = BundledPlugin.resolve(pkg);

    const rawManifest = fs.readFileSync(
      path.join(sourceDir, "manifest.json"),
      "utf-8"
    );

    this.sourceManifest = JSON.parse(rawManifest);
    this.sourceDir = sourceDir;
    this.targetDir = manager.fileManager.getDirectoryOf(this.sourceManifest);
  }

  static resolve(pkg: string) {
    return platformInfo.env.production
      ? path.join(platformInfo.resourcesPath, "bundled_plugins", pkg)
      : path.dirname(require.resolve(`${pkg}/manifest.json`));
  }

  isInstalled(): boolean {
    return fs.existsSync(this.targetDir);
  }

  isUninstalledByUser(): boolean {
    return (
      !this.isInstalled() &&
      !!this.manager.pluginSettings[this.sourceManifest.id]
    );
  }

  /**
   * True when the installed folder holds exactly the files that ship with
   * the app: none changed, none added, none missing.
   *
   * A development build trusts the folder as it is, so that a plugin under
   * development can be linked into it.
   */
  isVerified(): boolean {
    if (platformInfo.isDevelopment) return true;
    if (!this.isInstalled()) return false;

    let expected = sourceDigests.get(this.sourceDir);
    if (!expected) {
      expected = digestDirectory(this.sourceDir);
      sourceDigests.set(this.sourceDir, expected);
    }
    const actual = digestDirectory(this.targetDir);

    if (actual.size !== expected.size) return false;
    for (const [file, digest] of expected) {
      if (actual.get(file) !== digest) return false;
    }
    return true;
  }

  isUpdateAvailable(): boolean {
    return semver.gt(this.getBundledVersion(), this.getInstalledVersion());
  }

  private getBundledVersion() {
    return semver.coerce(this.sourceManifest.version);
  }

  private getInstalledVersion() {
    const installedPath = path.join(this.targetDir, "manifest.json");
    const installed = JSON.parse(fs.readFileSync(installedPath, "utf-8"));
    return semver.coerce(installed.version);
  }

  async install() {
    log.info(`Installing plugin ${this.sourceManifest.id}`);

    fs.cpSync(this.sourceDir, this.targetDir, { recursive: true });

    // HACK: This must be set, otherwise the plugin will be copied again
    await this.manager.setPluginSetting(this.sourceManifest.id, "autoUpdate", true);
  }

  async update() {
    log.info(
      `Updating plugin ${this.sourceManifest.id} to v${this.sourceManifest.version}`
    );

    fs.rmSync(this.targetDir, { recursive: true, force: true });
    fs.cpSync(this.sourceDir, this.targetDir, { recursive: true });

    // HACK: This must be set, otherwise the plugin will be copied again
    await this.manager.setPluginSetting(this.sourceManifest.id, "autoUpdate", true);
  }
}
