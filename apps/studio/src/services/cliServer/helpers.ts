import {
  CliError,
  type ActionAnswer,
  type ActionRequest,
  type SavedQuery,
  type Entity,
  type TableParams,
  type TableResult,
} from "@beekeeperstudio/rpc";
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
  if (!params.name) {
    throw new CliError("USAGE", "A table or view name is needed.");
  }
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

export function savedQueryId(raw: unknown): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id < 1) {
    throw new CliError("USAGE", `"${raw}" is not a saved query id.`, {
      hint: "Run `bks saved-queries list` to see the ids.",
      mcpHint: "Call `list_saved_queries` to see the ids.",
    });
  }
  return id;
}

export async function findSavedQuery(id: number): Promise<FavoriteQuery> {
  // text is not selected by default.
  const query = await FavoriteQuery.createQueryBuilder("q")
    .addSelect("q.text")
    .where("q.id = :id", { id })
    .getOne();
  if (!query) {
    throw new CliError("NOT_FOUND", `No saved query with id ${id}.`, {
      hint: "Run `bks saved-queries list` to see the ids.",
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
