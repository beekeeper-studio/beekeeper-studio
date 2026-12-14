import { TableFilter, TableOrView } from "@/lib/db/models";
import { Transport } from ".";
import _ from "lodash";
import ISavedQuery from "../interfaces/ISavedQuery";
import { JsonValue } from "@/types";
import { LoadViewParams } from "@beekeeperstudio/plugin";

export type PluginTabType = 'plugin-base' | 'plugin-shell';
export type CoreTabType = 'query' | 'table' | 'table-properties' | 'settings' | 'table-builder' | 'backup' | 'import-export-database' | 'restore' | 'import-table' | 'shell' | 'cli-activity'
export type TabType = CoreTabType | PluginTabType

const pickable = ['title', 'tabType', 'unsavedChanges', 'unsavedQueryText', 'tableName', 'schemaName', 'context']

export interface TransportOpenTab<Context = {}> extends Transport {
  tabType: TabType,
  unsavedChanges: boolean,
  title: string,
  titleScope?: string,
  alert: boolean,
  position: number,
  active: boolean,
  queryId?: number,
  usedQueryId?: number,
  unsavedQueryText?: string,
  tableName?: string,
  schemaName?: string,
  entityType?: string,
  connectionId: number,
  workspaceId?: number,
  filters?: string,
  lastActive?: Date|null,
  deletedAt?: Date|null
  isRunning: boolean, // not on the actual model, but used in frontend
  isTransaction: boolean, // not on the actual model, but used in frontend
  context: Context
}

/** Used when creating a new tab */
export type TransportOpenTabInit<Context = {}> = Omit<
  TransportOpenTab<Context>,
  | "id"
  | "createdAt"
  | "updatedAt"
  | "version"
  | "isRunning"
  | "connectionId"
  | "alert"
  | "position"
  | "active"
>;

export type TransportPluginShellTab = TransportOpenTab<PluginTabContext>;
export type TransportPluginTab = TransportOpenTab<PluginTabContext>;

export type PluginTabContext = {
  pluginId: string;
  pluginTabTypeId: string;
  /** A plugin can save the state of the tab here. For example, an AI plugin
     * can save the chat conversation here */
  data?: JsonValue;
  /** The command to execute on the plugin. Plugins cannot change this.
   * @since 5.4.0 */
  command?: string;
  /** Parameters to be passed to the plugin. Plugins cannot change this.
   * @since 5.4.0 */
  params?: LoadViewParams;
};

export namespace TabTypeConfig {
  interface BaseConfig {
    type: TabType;
    /** Default tab title, numbered automatically: "AI Shell #1", "AI Shell #2", etc. */
    name: string;
    /** Used for the dropdown menu next to the "new tab" icon. */
    menuItem?: {
      label: string;
      shortcut?: string;
      /** For plugins */
      command: string;
      /** For plugins */
      params?: LoadViewParams;
    };
  }

  interface CoreConfig extends BaseConfig {
    type: CoreTabType;
  }

  /** `"plugin-shell"` consists of two parts; an iframe at the top and a table at
   * the bottom. This tab looks almost identical to the query tab. The only
   * difference is, in this tab, the result table can be collapsed completely. */
  export interface PluginConfig extends BaseConfig, PluginRef {
    type: PluginTabType;
    icon?: string; // from material-icons
  }

  export interface PluginRef {
    /** Use plugin id from the manifest */
    pluginId: string;
    /** Use view id from the manifest. */
    pluginTabTypeId: string;
  }

  export type Config = CoreConfig | PluginConfig;
}

export function setFilters(obj: TransportOpenTab, filters: Nullable<TableFilter[]>) {
  if (filters && _.isArray(filters)) {
    obj.filters = JSON.stringify(filters);
  } else {
    obj.filters = null;
  }
  // for safety
  return obj;
}

export function getFilters(obj: TransportOpenTab): Nullable<TableFilter[]> {
  try {
    if (!obj.filters) return null;
    const result: TableFilter | TableFilter[] = JSON.parse(obj.filters);
    if (_.isArray(result)) return result;
    if (_.isObject(result)) return [result];
  } catch (ex) {
    console.warn("error inflating filter", obj.filters);
  }
  return null;
}

/**
 * A raw filter condition (eg `name like 'A%'`) is kept in `filters` as a JSON
 * string, next to the builder's JSON array. getFilters ignores it.
 */
export function setRawFilter(obj: TransportOpenTab, raw: Nullable<string>) {
  obj.filters = raw ? JSON.stringify(raw) : null;
  return obj;
}

export function getRawFilter(obj: TransportOpenTab): Nullable<string> {
  try {
    if (!obj.filters) return null;
    const result = JSON.parse(obj.filters);
    return _.isString(result) ? result : null;
  } catch (ex) {
    return null;
  }
}

/** Sets a table tab's filter from builder rows or a raw condition. */
export function setFilterInput(obj: TransportOpenTab, filters: Nullable<TableFilter[] | string>) {
  return _.isString(filters) ? setRawFilter(obj, filters) : setFilters(obj, filters)
}

export function isBeta(obj: TransportOpenTab): boolean {
  const betaTypes = ['backup', 'import-export-database', 'restore', 'import-table'];

  return betaTypes.includes(obj.tabType);
}

export function duplicate(obj: TransportOpenTab): TransportOpenTab {
  const result = {} as TransportOpenTab;
  result.tabType = obj.tabType;
  _.assign(result, _.pick(obj, pickable))
  return result;
}

/**
 * Decide what the query editor should show when a tab is (re)opened.
 * - originalText: the saved baseline used for dirty-comparison / discard.
 * - editorText:   what to load into the editor — the auto-saved in-progress
 *                 edits when the tab was left dirty, otherwise the baseline.
 *
 * `savedText` is the text of the linked saved query (FavoriteQuery / cloud
 * query), or null/undefined for a query that has never been saved.
 */
export function resolveEditorText(
  obj: Pick<TransportOpenTab, 'unsavedChanges' | 'unsavedQueryText'>,
  savedText?: string | null
): { originalText: string | null; editorText: string | null } {
  const baselineText = savedText || obj.unsavedQueryText || null
  // When the tab was left dirty, the auto-saved edits live in unsavedQueryText.
  // Restore those into the editor while keeping the saved text as the baseline,
  // so the dirty indicator shows and discarding reverts to the saved version.
  const editorText =
    obj.unsavedChanges && obj.unsavedQueryText != null
      ? obj.unsavedQueryText
      : baselineText
  return { originalText: baselineText, editorText }
}

export function findTable(obj: TransportOpenTab, tables: TableOrView[]): TableOrView | null {
  const result = tables.find((t) => {
    return obj.tableName === t.name &&
      (!obj.schemaName || obj.schemaName === t.schema);
  });
  return result;
}

export function findQuery(obj: TransportOpenTab, queries: ISavedQuery[]): ISavedQuery | null {
  return queries.find((q) => q.id === obj.queryId);
}

// we want a loose match here, this is used to determine if we open a new tab or not
export function matches(obj: TransportOpenTab, other: TransportOpenTab): boolean {
  // new tabs don't have a workspace set
  if (other.workspaceId && obj.workspaceId && obj.workspaceId !== other.workspaceId) {
    return false;
  }

  switch (other.tabType) {
    case 'table-properties':
      return obj.tableName === other.tableName &&
        (obj.schemaName || null) === (other.schemaName || null) &&
        (obj.entityType || null) === (other.entityType || null) &&
        (obj.tabType || null) === (other.tabType || null);
    case 'table':
      return obj.tableName === other.tableName &&
        (obj.schemaName || null) === (other.schemaName || null) &&
        (obj.entityType || null) === (other.entityType || null);
    case 'import-export-database':
      // we store export state in the store, so don't want multiple open
      // at a time.
      return obj.tabType === 'import-export-database'
    case 'query':
      return (obj.queryId === other.queryId && !_.isNil(obj.queryId) && !_.isNil(other.queryId)) ||
        (obj.usedQueryId === other.usedQueryId && !_.isNil(obj.usedQueryId) && !_.isNil(other.usedQueryId))
    case 'backup':
      return obj.tabType === 'backup';
    case 'cli-activity':
      return obj.tabType === 'cli-activity' &&
        obj.context?.clientId === other.context?.clientId;
    case 'restore':
      return obj.tabType === 'restore';
    case 'import-table':
      return obj.tabType === 'import-table' &&
      obj.tableName === other.tableName &&
      (obj.schemaName || null) === (other.schemaName || null);
    default:
      return false
  }
}
