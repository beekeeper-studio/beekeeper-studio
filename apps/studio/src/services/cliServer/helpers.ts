import {
  CliError,
  type ActionAnswer,
  type ActionRequest,
  type SavedQuery,
  type Entity,
  type TableParams,
  type TableResult,
  type Tab,
  type TabSummary,
  type TableFilterInput,
} from "@beekeeperstudio/client";
import {
  getFilters,
  getRawFilter,
  type TransportOpenTab,
} from "@/common/transport/TransportOpenTab";
import { z } from "zod";
import { FavoriteQuery } from "@/common/appdb/models/favorite_query";
import type { State } from "@/handlers/handlerState";
import _ from "lodash";
import type { BasicDatabaseClient } from "@/lib/db/clients/BasicDatabaseClient";
import type { CliRequestContext } from "./types";

export const EXCERPT_LENGTH = 250;

const REVOKE_TO_CHANGE_ACCESS =
  "Access is chosen when the client is approved. To change it, revoke this client " +
  "in Beekeeper Studio (CLI icon at the bottom left), ";

export const CHANGE_ACCESS_HINTS = {
  hint: REVOKE_TO_CHANGE_ACCESS + "then run `bks request-access` again.",
  mcpHint: REVOKE_TO_CHANGE_ACCESS + "then call `request_access` again.",
};

export async function findTable(
  params: TableParams,
  context: CliRequestContext,
): Promise<TableResult> {
  const { state } = context;
  const found = await findEntity(state.connection, params.name, params.schema);
  return {
    schema: found.schema,
    name: found.name,
    entityType: found.entityType,
  };
}

export async function findEntity(
  client: BasicDatabaseClient<any, any>,
  name: string,
  schema: string | undefined,
): Promise<Entity> {
  const filter = { schema: schema ?? null };
  const tables = await client.listTables(filter);
  const views = await client.listViews(filter);
  const materializedViews = await client.listMaterializedViews(filter);
  const entities = [
    ...tables.map((t) => ({
      schema: t.schema || undefined,
      name: t.name,
      entityType: "table" as const,
    })),
    ...views.map((v) => ({
      schema: v.schema || undefined,
      name: v.name,
      entityType: "view" as const,
    })),
    ...materializedViews.map((v) => ({
      schema: v.schema || undefined,
      name: v.name,
      entityType: "materialized-view" as const,
    })),
  ];
  let matches = entities.filter((e) => e.name === name);
  if (matches.length === 0) {
    const lowered = name.toLowerCase();
    matches = entities.filter((e) => e.name.toLowerCase() === lowered);
  }
  if (matches.length === 0) {
    const where = schema ? ` in schema "${schema}"` : "";
    throw new CliError(
      "NOT_FOUND",
      `No table or view named "${name}"${where}.`,
      {
        hint: "Run `bks tables` or `bks views` to see the available names.",
        mcpHint:
          "Call `list_tables` or `list_views` to see the available names.",
      },
    );
  }
  if (matches.length > 1) {
    const schemas = _.uniq(matches.map((e) => e.schema || "(none)"));
    throw new CliError(
      "AMBIGUOUS_ENTITY",
      `"${name}" exists in more than one schema: ${schemas.join(", ")}.`,
      {
        hint: "Pass --schema <schema> to pick one.",
        mcpHint: "Pass `schema` to pick one.",
      },
    );
  }

  return matches[0];
}

/** Asks the user to allow this one call. Throws when they deny it. */
export async function confirm(
  context: CliRequestContext,
  action: string,
  sql?: string,
): Promise<ActionAnswer> {
  const request: ActionRequest = {
    clientName: context.client.name,
    connectionName: connectionDisplayName(context.state),
    action,
    sql,
  };
  let answer: ActionAnswer;
  try {
    answer = await context.state.rendererClient.request(
      "cli/confirmAction",
      { ...request },
      { signal: context.signal },
    );
  } catch (error) {
    if (!context.signal?.aborted) {
      throw error;
    }
    answer = { allowed: false };
  }
  if (!answer.allowed) {
    throw new CliError(
      "ACTION_DENIED",
      `The request to ${action} was denied in Beekeeper Studio.`,
    );
  }
  return answer;
}

export async function findSavedQuery(id: number): Promise<FavoriteQuery> {
  // text is not selected by default.
  const query = await FavoriteQuery.createQueryBuilder("q")
    .addSelect("q.text")
    .where("q.id = :id", { id })
    .getOne();
  if (!query) {
    throw new CliError("NOT_FOUND", `No saved query with id ${id}.`, {
      hint: "Run `bks saved-query list` to see the ids.",
      mcpHint: "Call `list_saved_queries` to see the ids.",
    });
  }
  return query;
}

export async function loadSavedQuery(id: number): Promise<SavedQuery> {
  const query = await findSavedQuery(id);
  return { ...query.toSummary(), text: query.text };
}

/** Lets the window refresh its saved query list. */
export function notifySavedQueryChanged(
  connectionState: State,
  id: number,
): void {
  connectionState.port?.postMessage({
    type: "cli/savedQueryChanged",
    input: { id },
  });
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

export const LIST_TABS_HINT = "Run `bks tab list` to see the open tabs.";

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
    if (tab.schemaName) summary.schema = tab.schemaName;
  }

  if (tab.tabType === "query" && tab.queryId) {
    summary.savedQueryId = tab.queryId;
  }

  return summary;
}

/** An open tab, by id. Throws NOT_FOUND when it is not open. */
export async function findOpenTab(
  context: CliRequestContext,
  tabId: number,
): Promise<Tab> {
  const tabs = await context.state.rendererClient.request(
    "tabs/list",
    {},
  );

  const tab = tabs.find((t) => t.id === Number(tabId));
  if (!tab) {
    throw new CliError("NOT_FOUND", `No open tab with id ${tabId}.`, {
      hint: LIST_TABS_HINT,
    });
  }

  const result: Tab = toTabSummary(tab);

  if (tab.tabType === "table") {
    const filters = getRawFilter(tab) ?? getFilters(tab);
    if (filters) result.filters = filters as TableFilterInput;
  }

  if (tab.tabType === "query") {
    // A tab that was never shown has not loaded its saved query's text yet.
    let sql = tab.unsavedQueryText;
    if (sql == null && tab.queryId) {
      sql = (await findSavedQuery(tab.queryId).catch(() => null))?.text;
    }
    result.sql = sql ?? "";
  }

  return result;
}

/** An open query tab, by id. Throws when it is not open or is another kind of tab. */
export async function findQueryTab(
  context: CliRequestContext,
  tabId: number,
): Promise<Tab> {
  const tab = await findOpenTab(context, tabId);
  if (tab.type !== "query") {
    throw new CliError(
      "NOT_FOUND",
      `Tab ${tabId} is a ${tab.type} tab, not a query tab.`,
      { hint: LIST_TABS_HINT },
    );
  }
  return tab;
}

export async function findTableTab(
  context: CliRequestContext,
  tabId: number,
): Promise<Tab> {
  const tab = await findOpenTab(context, tabId);
  if (tab.type !== "table") {
    throw new CliError(
      "NOT_FOUND",
      `Tab ${tabId} is a ${tab.type} tab, not a table tab.`,
      { hint: LIST_TABS_HINT },
    );
  }
  return tab;
}

export const tabIdSchema = z
  .unknown()
  // Negative for tabs of a connection that isn't saved.
  .refine((id) => id !== null && id !== "" && Number.isInteger(Number(id)) && Number(id) !== 0, {
    error: (issue) =>
      issue.input === undefined
        ? "The id of a tab is needed."
        : `"${issue.input}" is not a tab id.`,
    params: { hint: LIST_TABS_HINT },
  })
  .describe("Id of the tab, from list_tabs.");

export const tableNameSchema = z
  .string({ error: "A table or view name is needed." })
  .min(1, { error: "A table or view name is needed." })
  .describe("Table or view name.");
