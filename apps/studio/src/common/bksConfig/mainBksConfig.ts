import rawLog from "@bksLogger";
import platformInfo from "@/common/platform_info";
import * as path from "path";
import _ from "lodash";
import { existsSync, readFileSync, accessSync, constants, mkdirSync, writeFileSync } from "fs";
import { parseIni, processRawConfig } from "@/config/helpers";
import {
  BksConfigProvider,
  ConfigEntryDetailWarning,
  BksConfigSource,
  BksConfig,
} from "./BksConfigProvider";

type ConfigFileName =
  | "default.config.ini"
  | "system.config.ini"
  | "user.config.ini"
  | "local.config.ini"
  | "deprecated.config.ini";

const log = rawLog.scope("BksConfig");

/**
 * Check any config keys from `newConfig` that we don't recognize based on
 * `defaultConfig`.
 **/
export function checkUnrecognized(
  defaultConfig: IBksConfig,
  newConfig: Partial<IBksConfig>,
  deprecated: Partial<IBksConfig>,
  sourceName: "system" | "user"
): ConfigEntryDetailWarning[] {
  const results: ConfigEntryDetailWarning[] = [];

  function traverse(obj: Record<string, any>, parentPath = "") {
    for (const key of Object.keys(obj)) {
      const path = parentPath ? `${parentPath}.${key}` : key;

      // Skip validation for plugin configurations (plugins and plugins.[plugin-id])
      if (path === 'plugins' || /^plugins\.[^.]+/.test(path)) {
        continue;
      }

      let unrecognized = !_.has(defaultConfig, path) && !_.has(deprecated, path);

      // Force recognized for custom registries (under the section `[pluginSystem.registries.customRegistryName]`)
      // But only for the keys we want (`pluginSystem.registries.custom.hello` will throw a warning)
      if (/^pluginSystem\.registries\.[^.]+(?:\.(?:owner|repo|file))?$/.test(path)) {
        unrecognized = false;
      }

      const value = obj[key];

      if (unrecognized) {
        const section = typeof value === "object" ? path : parentPath;
        results.push({
          type: "unrecognized-key",
          sourceName,
          section,
          path,
        });
      } else if (typeof value === "object" && !Array.isArray(value)) {
        traverse(value, path);
      }
    }
  }

  traverse(newConfig);

  return results;
}

/** Check if any config keys from `source` conflict with `target`. **/
export function checkConflicts(
  source: Partial<IBksConfig>,
  target: Partial<IBksConfig>,
  sourceName: "system" | "user"
): ConfigEntryDetailWarning[] {
  const results: ConfigEntryDetailWarning[] = [];

  function traverse(obj: Record<string, any>, parentPath = "") {
    for (const key of Object.keys(obj)) {
      const path = parentPath ? `${parentPath}.${key}` : key;
      const value = obj[key];
      if (typeof value === "object" && !Array.isArray(value)) {
        traverse(value, path);
      } else if (_.has(target, path)) {
        results.push({
          type: "system-user-conflict",
          sourceName,
          section: parentPath,
          path,
        });
      }
    }
  }

  traverse(source);

  return results;
}

export function checkDeprecations(
  config: Partial<IBksConfig>,
  deprecations: Partial<IBksConfig>,
  sourceName: "system" | "user"
): ConfigEntryDetailWarning[] {
  const results: ConfigEntryDetailWarning[] = [];

  function traverse(obj: Record<string, any>, parentPath = "") {
    for (const key of Object.keys(obj)) {
      const path = parentPath ? `${parentPath}.${key}` : key;
      const value = obj[key];
      if (typeof value === "object" && !Array.isArray(value)) {
        traverse(value, path);
      } else if (_.has(config, path)) {
        results.push({
          type: "deprecated-key",
          sourceName,
          section: parentPath,
          path,
          value
        });
      }
    }
  }

  traverse(deprecations);

  return results;
}

const bundledConfigPath = path.join(process.resourcesPath);

function copyBundledConfig(file: ConfigFileName, dest: string) {
  log.info(`Copying bundled config ${file} to ${dest}.`);
  const src = path.join(bundledConfigPath, file);
  if (!existsSync(src)) {
    throw new Error(
      `Bundled config file not found: ${src}. This should not happen. Please report an issue.`
    );
  }
  try {
    accessSync(path.dirname(dest), constants.W_OK);
    // Copy the contents without inheriting read-only permissions from the bundle.
    writeFileSync(dest, readFileSync(src));
  } catch (err) {
    log.warn(`Skipping copy of ${file}. Permission denied or dest not writable:`, err.message);
  }
}

function readConfig(filePath: string, preserveComments: boolean = false) {
  try {
    const config = parseIni(readFileSync(filePath, "utf-8"), preserveComments);
    log.debug(`Successfully read config ${filePath}.`);
    return processRawConfig(config);
  } catch (error) {
    log.error(`Failed reading config ${filePath}.`, error);
    throw error;
  }
}

export function loadConfig(file: "default.config.ini", preserveComments?: boolean): IBksConfig;
export function loadConfig(file: Omit<ConfigFileName, "default.config.ini">, preserveComments?: boolean): Partial<IBksConfig>;
export function loadConfig(file: ConfigFileName, preserveComments: boolean = false): IBksConfig | Partial<IBksConfig> {
  log.debug(`Loading config ${file}.`);

  const isDev = platformInfo.isDevelopment || platformInfo.testMode;
  const filePath = path.join(resolveConfigDir(), file);

  if (!isDev && file === "system.config.ini") {
    let systemConfigPath: string;
    switch (platformInfo.platform) {
      case "mac":
        systemConfigPath = "/Library/Application Support/beekeeper-studio";
      break;
      case "linux":
        systemConfigPath = "/etc/beekeeper-studio";
      break;
      case "windows": {
        const programData = process.env.ProgramData || "C:\\ProgramData";
        systemConfigPath = path.join(programData, "beekeeper-studio");
        break;
      }
    }
    if (!systemConfigPath) {
      log.warn(`Failed loading system config. Unable to determine system config path. platform: ${platformInfo.platform}`);
      return {};
    }
    const systemConfigFilePath = path.join(systemConfigPath, file);
    if (!existsSync(systemConfigFilePath)) {
      log.warn(`Failed loading system config. System config path not found: ${systemConfigFilePath}`);
      return {};
    }
    return readConfig(systemConfigFilePath, preserveComments);
  }

  if (!isDev && file === "default.config.ini") {
    // We always read the bundled version of default.config.ini and
    // system.config.ini so it's not possible for users to modify it. However,
    // we want to make sure they can read them for reference.
    copyBundledConfig(file, filePath);
    return readConfig(path.join(bundledConfigPath, file), preserveComments);
  }

  if (!isDev && file === "deprecated.config.ini") {
    return readConfig(path.join(bundledConfigPath, file), preserveComments);
  }

  if (!existsSync(filePath)) {
    if (isDev) {
      throw new Error(`Failed loading config. File not found: ${filePath}`);
    }
    copyBundledConfig(file, filePath);
  }

  return readConfig(filePath, preserveComments);
}

export function resolveConfigDir() {
  const dirpath = path.resolve(__dirname);

  if (platformInfo.testMode) {
    return path.dirname(require.resolve('beekeeper-studio/package.json'));
  }

  if (!platformInfo.isDevelopment) {
    return platformInfo.userDirectory;
  }

  if (dirpath.includes("node_modules")) {
    return dirpath.split("node_modules")[0];
  }

  if (process.env.CLI_MODE) {
    return path.resolve(dirpath);
  }

  return path.resolve(__dirname, "..");
}

/** The user config file: `local.config.ini` in development, `user.config.ini` otherwise. */
function userConfigFileName(): "local.config.ini" | "user.config.ini" {
  return platformInfo.isDevelopment ? "local.config.ini" : "user.config.ini";
}

/** Full path of the user config file that `loadBksConfigSource` reads. */
export function userConfigPath(): string {
  return path.join(resolveConfigDir(), userConfigFileName());
}

export const USER_CONFIG_TEMPLATE = `; Beekeeper Studio user configuration
; Settings here override the defaults. Restart Beekeeper Studio after saving.
; Reference: https://docs.beekeeperstudio.io/user_guide/configuration/
`;

/**
 * Creates the config file at `filePath` from `USER_CONFIG_TEMPLATE` if it
 * doesn't exist yet. An existing file is never touched.
 *
 * @returns true if the file was created
 */
export function ensureConfigFile(filePath: string): boolean {
  if (existsSync(filePath)) return false;
  mkdirSync(path.dirname(filePath), { recursive: true });
  try {
    // `wx` fails instead of overwriting if the file appeared in the meantime
    writeFileSync(filePath, USER_CONFIG_TEMPLATE, { flag: "wx" });
  } catch (e) {
    if (e?.code === "EEXIST") return false;
    throw e;
  }
  log.info(`Created user config at ${filePath}`);
  return true;
}

function collectConfigWarnings(
  defaultConfig: IBksConfig,
  systemConfig: Partial<IBksConfig>,
  userConfig: Partial<IBksConfig>,
  deprecatedConfig: Partial<IBksConfig>
) {
  const systemConfigWarnings = checkUnrecognized(
    defaultConfig,
    systemConfig,
    deprecatedConfig,
    "system"
  );
  const userConfigWarnings = checkUnrecognized(
    defaultConfig,
    userConfig,
    deprecatedConfig,
    "user"
  );
  const systemUserConflicts = checkConflicts(userConfig, systemConfig, "user");
  const userDeprecations = checkDeprecations(userConfig, deprecatedConfig, "user");
  const systemDeprecations = checkDeprecations(systemConfig, deprecatedConfig, "system");

  const warnings = systemConfigWarnings.concat(
    userConfigWarnings,
    systemUserConflicts,
    userDeprecations,
    systemDeprecations
  );
  return warnings;
}

export function loadBksConfigSource(): BksConfigSource {
  log.info(`Loading configs.`);

  const defaultConfig: IBksConfig = loadConfig("default.config.ini");
  const systemConfig: Partial<IBksConfig> = loadConfig("system.config.ini");
  const deprecatedConfig: Partial<IBksConfig> = loadConfig("deprecated.config.ini");
  let userConfig: Partial<IBksConfig> = {};
  try {
    userConfig = loadConfig(userConfigFileName());
  } catch (e) {
    log.warn(`Failed loading user config. Ignoring.`, e);
  }

  const warnings = collectConfigWarnings(
    defaultConfig,
    systemConfig,
    userConfig,
    deprecatedConfig
  );
  const source: BksConfigSource = {
    defaultConfig,
    systemConfig,
    userConfig,
    warnings,
  };

  log.info(`Configs successfully loaded with ${warnings.length} warnings.`);
  if (warnings.length > 0) {
    log.warn("Warnings:", warnings);
  }
  log.info(`Default config: ${JSON.stringify(defaultConfig, null, 2)}`);
  log.info(`System config: ${JSON.stringify(systemConfig, null, 2)}`);
  log.info(`User config: ${JSON.stringify(userConfig, null, 2)}`);

  return source;
}

export function mainBksConfig(): BksConfig {
  return BksConfigProvider.create(loadBksConfigSource(), platformInfo);
}
