import {
  type BinaryValue,
  type QueryTab,
  type Tab,
} from "@/cli/protocol";
import type { TransportOpenTab } from "@/common/transport/TransportOpenTab";
import type { State } from "@/handlers/handlerState";

/** Do not expose some data like SQL, filters, plugin's data, etc.. */
export function normalizeTab(tab: TransportOpenTab): Tab | QueryTab {
  const result: Tab = {
    id: tab.id,
    type: tab.tabType,
    title: tab.title,
    active: !!tab.active,
    unsaved: !!tab.unsavedChanges,
  };

  if (tab.tabType === "table" || tab.tabType === "table-properties") {
    result.name = tab.tableName;
    if (tab.schemaName) {
      result.schema = tab.schemaName;
    }
  }

  if (tab.tabType === "query" && tab.queryId) {
    return { ...result, type: "query", savedQueryId: tab.queryId };
  }

  return result;
}

/** JSON would otherwise write a Buffer as an array of bytes. */
export function toJsonValue(value: unknown): unknown {
  if (value instanceof ArrayBuffer) {
    return {
      type: "binary",
      encoding: "hex",
      data: Buffer.from(value).toString("hex"),
    } satisfies BinaryValue;
  }
  if (ArrayBuffer.isView(value)) {
    return {
      type: "binary",
      encoding: "hex",
      data: Buffer.from(
        value.buffer,
        value.byteOffset,
        value.byteLength,
      ).toString("hex"),
    } satisfies BinaryValue;
  }
  return value;
}

export function connectionDisplayName(state: State): string {
  const config = state.usedConfig;
  if (config?.name) {
    return config.name;
  }
  const type =
    config?.connectionType || state.connection?.connectionType || "database";
  const database = state.database || config?.defaultDatabase;
  // The host is a placeholder for file based databases; the path says it all.
  const location = state.dialectData?.localFile
    ? database
    : [config?.host, database].filter(Boolean).join("/");
  return location ? `${type} ${location}` : `${type} ${state.id.slice(0, 8)}`;
}
