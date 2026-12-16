import {
  type Access,
  type AccessPreset,
  type ApprovedConnection,
  type BinaryValue,
  type OpenConnection,
  type TabSummary,
} from "@beekeeperstudio/client";
import _ from "lodash";
import globals from "@/common/globals";
import type { TransportOpenTab } from "@/common/transport/TransportOpenTab";
import type { State } from "@/handlers/handlerState";

const ACCESS_PRESETS: Record<Exclude<AccessPreset, "custom">, Access> = {
  "read-only": globals.cli.readOnlyAccess,
  "schema-only": globals.cli.schemaOnlyAccess,
  full: globals.cli.fullAccess,
};

/** The preset `access` matches, or custom. */
export function presetOf(access: Access): AccessPreset {
  const names = Object.keys(ACCESS_PRESETS) as (keyof typeof ACCESS_PRESETS)[];
  return (
    names.find((name) => _.isEqual(ACCESS_PRESETS[name], access)) ?? "custom"
  );
}

/** The connection as request-access reports it, without the database path. */
export function approvedConnection(
  connection: OpenConnection,
): ApprovedConnection {
  return _.pick(connection, ["id", "name", "connectionType", "readOnlyMode"]);
}

/** An open tab as the CLI describes it in a list. */
export function toTabSummary(tab: TransportOpenTab): TabSummary {
  const summary: TabSummary = {
    id: tab.id,
    type: tab.tabType,
    title: tab.title,
    active: !!tab.active,
    unsaved: !!tab.unsavedChanges,
  };

  if (tab.tabType === "table" || tab.tabType === "table-properties") {
    summary.name = tab.tableName;
    if (tab.schemaName) {
      summary.schema = tab.schemaName;
    }
  }

  if (tab.tabType === "query" && tab.queryId) {
    summary.savedQueryId = tab.queryId;
  }

  return summary;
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

const REVOKE_TO_CHANGE_ACCESS =
  "Access is chosen when the client is approved. To change it, revoke this client " +
  "in Beekeeper Studio (CLI icon at the bottom left), ";

export const CHANGE_ACCESS_HINTS = {
  hint: REVOKE_TO_CHANGE_ACCESS + "then run `bks request-access` again.",
  mcpHint: REVOKE_TO_CHANGE_ACCESS + "then call `request_access` again.",
};
