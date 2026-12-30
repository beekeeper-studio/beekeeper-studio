import type { RequestPayload, ResponseData } from "@beekeeperstudio/plugin/dist/internal";
import PluginStoreService from "./web/PluginStoreService";
import rawLog from "@bksLogger";
import type { UtilityConnection } from "@/lib/utility/UtilityConnection";
import { FileHelpers, JsonValue } from "@/types";
import type Noty from "noty";

/**
 * The kind of the tab. There is only one kind currently:
 *
 * - `base-tab`: A plain tab with no special UI.
 * - `shell-tab`: Like a query tab. This tab has two main parts; A plugin's
 *   `<iframe>` (placed at the top), and a table component (placed at the
 *   bottom). The table can be collapsed completely.
 **/
export type TabType = "shell" | "base";

export type PluginView = {
  /** The id of the view. */
  id: string;
  /** The name of the view that will be displayed in the UI */
  name: string;
  /** The type of the view. */
  type: `${TabType}-tab`;
  /** The html entry point of the view. For example, `index.html`. */
  entry: string;
};

/** @alias PluginView */
export type View = PluginView;

export type PluginMenuItemPlacement =
  | "newTabDropdown" // Shown in the dropdown list when opening a new tab
  | "menubar.tools" // Shown in the tools menu
  | "editor.query.context" // Context menu inside the query editor
  | "editor.query.toolbar" // Button in the query editor toolbar, next to Run
  | "results.cell.context" // Context menu on a cell
  | "results.columnHeader.context" // Context menu on a column header
  | "results.rowHeader.context" // Context menu on a row header
  | "results.corner.context" // Context menu on the top left corner
  | "results.statusbar" // Visualize button in the query results status bar
  | "tableTable.cell.context" // Context menu on a cell
  | "tableTable.columnHeader.context" // Context menu on a column header
  | "tableTable.rowHeader.context" // Context menu on a row header
  | "tableTable.corner.context" // Context menu on the top left corner
  | "tableTable.statusbar" // Visualize button in the table view status bar
  | "tab.query.header.context" // Context menu on the query tab header
  | "tab.table.header.context" // Context menu on the table tab header
  | "entity.table.context" // Context menu on a table
  | "entity.schema.context" // Context menu on a schema
  | "entity.routine.context" // Context menu on a routine
  | "structure.statusbar.menu"; // Button rendered in the structure view status bar

/**
 * Conditions a menu item can wait for with `enabledWhen`. The item stays
 * visible but disabled until the condition holds.
 *
 * - `explainResult`: the result came from an `EXPLAIN` statement, or has
 *   the columns of a query plan. Reported by `results.statusbar`.
 */
export type PluginMenuItemCondition = "explainResult";

/** A single menu item contributed by a plugin. */
export interface PluginMenuItem {
  /** The command or id of the menu item. This will be passed to the plugin. */
  command: string;

  /** User-facing label shown in the UI for this menu item. */
  name: string;

  /** Short explanation of what this command does. */
  description?: string;

  /** The ID of a view defined in `capabilities.views`; the host opens a
   * new tab of that view. */
  view: string;

  /** Location or locations in the app where this menu item should appear,
   * expressed as a string or array of strings. */
  placement: PluginMenuItemPlacement | PluginMenuItemPlacement[];

  /** Material icon name shown next to the item. Falls back to the
   * manifest's `icon`. */
  icon?: string;

  /** Keep the item disabled until this condition holds. Only menus that
   * report the condition apply it; elsewhere the item is always enabled. */
  enabledWhen?: PluginMenuItemCondition;

  /** Optional group identifier for sorting and grouping items within a
   * placement.
   * @todo planned */
  group?: string;

  /** Optional numeric order for fine-grained sorting within a group, with
   * lower numbers shown first.
   * @todo planned */
  order?: number;
}

/** For NativeMenuBuilder.ts */
export type NativePluginMenuItem = {
  id: string;
  pluginId: string;
  label: string;
  command: string;
  accelerator?: string;
};

/** Used by earlier versions of AI Shell. */
type LegacyViews = {
  tabTypes?: {
    id: string;
    name: string;
    kind: TabType;
    /** Same as `entry` above. */
    entry: string;
  }[];
}

export type Manifest = ManifestV0 | ManifestV1;

export type ExtensionManifest = {
  id: string;
  name: string;
  author:
  | string
  | {
    name: string;
    url: string;
  };
  description: string;
  version: string;
};

export type ThemeManifest = ExtensionManifest;

export type ManifestV0 = {
  manifestVersion?: 0;
  id: string;
  name: string;
  author:
  | string
  | {
    name: string;
    url: string;
  };
  description: string;
  version: string;
  minAppVersion?: string;
  /** Material UI icon name. https://fonts.google.com/icons?icon.set=Material+Icons */
  icon?: string;
  /** Provide all extension points here. */
  capabilities: {
    /** The list of views provided by the plugin. */
    views: LegacyViews;
    /** The list of menu items provided by the plugin. */
    menu: PluginMenuItem[];
  };
  /** The path to the plugin's root directory. This is helpful when you use a bundler to build the project to a `dist/` directory for example. */
  pluginEntryDir?: string;
  /** @todo not yet implemented. This is a list of settings that can be configured by config files. */
  settings?: {
    id: string;
    name: string;
    type: "string" | "number" | "boolean";
    description?: string;
    default: string | number | boolean;
  }[];
  /** @todo not yet implemented */
  permissions?: (
    | "run-custom-queries"
    | "create-entities"
    | "edit-entities"
  )[];
}

export type ManifestV1 = Omit<ManifestV0, "manifestVersion" | "capabilities"> & {
  manifestVersion: 1;
  capabilities: Omit<ManifestV0["capabilities"], "views"> & {
    views: PluginView[];
  }
};

/**
 * The raw structure of a plugin/theme entry that is found in the registry files:
 * - plugins.json
 * - community-plugins.json
 * - community-themes.json
 *
 * @see {@link https://github.com/beekeeper-studio/beekeeper-studio-plugins}
 */
export type RawPluginRegistryEntry = Pick<
  ExtensionManifest,
  "id" | "name" | "author" | "description"
> & {
  repo: string;
};

/**
 * The plugin entry we will typically work with, since it's useful to keep
 * the origin around and such
 */
export type ExtensionRegistryEntry = RawPluginRegistryEntry & {
  origin: ExtensionOrigin;
}

export type RegistryMap = {
  official: ExtensionRegistryEntry[],
  community: ExtensionRegistryEntry[]
} & {
  [key: string]: ExtensionRegistryEntry[]
};

export interface ExtensionUI extends ExtensionRegistryEntry, ExtensionManifest {
  installing: boolean;
  installed: boolean;
  enabled: boolean;
  loadable: boolean;
  error: unknown;
  updateAvailable: boolean;
  checkingForUpdates: boolean;
  disabled: boolean;
}

export interface Release<Manifest extends ExtensionManifest> {
  manifest: Manifest;
  sourceArchiveUrl: string;
  checksum: string;
}

export interface ExtensionRepository {
  latestRelease: Release<ExtensionManifest>;
  readme: string;
  downloadCount?: number;
}

export interface RegistryConfig {
  name: string,
  origin: ExtensionOrigin,
  owner: string,
  repo: string,
  file: string
}

export type OnViewRequestListener = (params: OnViewRequestListenerParams) => void | Promise<void>;

export type OnViewRequestListenerParams = {
  source: HTMLIFrameElement;
  request: RequestPayload;
  after: (callback: AfterViewRequestCallback) => void;
  modifyResult: (callback: ViewResultModifier) => void;
}

export type AfterViewRequestCallback = (response: ResponseData) => void;

export type ViewResultModifier = (result: ResponseData['result']) => ResponseData['result'] | Promise<ResponseData['result']>;

export type PluginSettings = {
  autoUpdate: boolean;
  disabled?: boolean;
  readOnly?: boolean;
}

export type PluginSettingsMap = {
  [pluginId: string]: PluginSettings
}

export type WebPluginContext = {
  manifest: ManifestV1;
  store: PluginStoreService;
  utility: UtilityConnection;
  log: ReturnType<typeof rawLog.scope>;
  appVersion: string;
  pluginOrigin: ExtensionOrigin;
  /** See `PluginSnapshot.verified`. */
  pluginVerified: boolean;
  fileHelpers: FileHelpers;
  noty: {
    success(text: string, options?: any): Noty;
    error(text: string, options?: any): Noty;
    warning(text: string, options?: any): Noty;
    info(text: string, options?: any): Noty;
  };
  confirm(title?: string, message?: string, options?: { confirmLabel?: string, cancelLabel?: string, variant?: string }): Promise<boolean>;
  createNewTab(viewId: string, command: string, params?: JsonValue): void;
}

export type PluginSnapshot = {
  manifest: ManifestV1;
  /** Is this compatible with the current app version? */
  loadable: boolean;
  origin: ExtensionOrigin;
  disableState: PluginDisableState;
  /**
   * True when the installed files are exactly the copy that ships with this
   * build of the app. Only ever set for bundled plugins. `origin` is decided
   * by the plugin's id, which anyone can put in a manifest; this is not.
   */
  verified?: boolean;
};

export type ThemeSnapshot = {
  manifest: ThemeManifest;
  origin: ExtensionOrigin;
  disableState: ThemeDisableState;
};

export type ThemeDisableState =
  | { disabled: false }
  | {
      disabled: true;
      reason:
        | "community-themes-disabled"
        | "unlisted-theme-disabled"
        | "missing-style"
        | "license-required";
    };

export type WebPluginManagerStatus = "initializing" | "ready" | "failed-to-initialize";

export type WebPluginViewInstance = {
  iframe: HTMLIFrameElement;
  context: any;
}

export type Keybinding = {
  placement: PluginMenuItemPlacement;
  path: string;
  handler: Function;
};

export type CreatePluginTabOptions = {
  manifest: Manifest;
  viewId: string;
  params?: JsonValue;
  command: string;
};

/**
 * By default, `disabled` is `false`.
 * This value may be modified by other modules (e.g. {@link ConfigurationModule}).
 */
type PluginDisableState =
  | { disabled: false }
  | {
      disabled: true;
      reason:
        | "plugin-system-disabled"
        | "official-plugins-disabled"
        | "community-plugins-disabled"
        | "custom-registries-disabled"
        | "unlisted-disabled"
        | "disabled-by-config"
        | "max-plugins-reached";
    };

/**
 * Indicates where an extension (plugin or theme) originates from:
 * - `bundled`: Features built with the plugin system that are bundled with the app
 * - `official`: {@link https://github.com/beekeeper-studio/beekeeper-studio-plugins/blob/main/plugins.json}
 * - `community`: {@link https://github.com/beekeeper-studio/beekeeper-studio-plugins/blob/main/community-plugins.json}
 * - `custom`: Custom plugin from a custom third party repo (Business/Dev only)
 * - `unlisted`: Not listed in either repository
 */
export type ExtensionOrigin = "bundled" | "official" | "community" | "custom"| "unlisted";
