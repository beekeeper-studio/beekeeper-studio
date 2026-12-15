import crypto from "crypto";
import _ from "lodash";
import type { JSONRPCID, JSONRPCRequest, JSONRPCResponse } from "json-rpc-2.0";
import type { CliRequestContext } from "./types";

/** Written when a call starts. */
export interface CliActivityStarted {
  event: "started";
  time: string;
  requestId: JSONRPCID;
  method: string;
  /** A hash of the client's token, so the token itself never reaches the log. Null without a token. */
  clientId: string | null;
  /** The client's name, as the bks command detected it. Null when it isn't known. */
  clientName: string | null;
  /** The params as received, SQL included (cut at CLI_AUDIT_SQL_MAX_CHARS). */
  params: Record<string, unknown> | null;
}

/** Written when a call ends, successfully or not. */
export interface CliActivityEnded extends Omit<CliActivityStarted, "event"> {
  event: "ended";
  ok: boolean;
  durationMs: number;
  error?: { code: string; message: string };
  /** Per-command summary of the response. Never the data itself. */
  result?: Record<string, unknown>;
}

export const CLI_AUDIT_SQL_MAX_CHARS = 10000;

function sum(values: unknown[]): number | null {
  const numbers = values.filter((v): v is number => typeof v === "number");
  return numbers.length ? numbers.reduce((a, b) => a + b, 0) : null;
}

export function summarizeResult(
  method: string | null,
  result: any,
): Record<string, unknown> {
  if (!result || typeof result !== "object") return {};
  switch (method) {
    case "listOpenConnections": {
      const connections: any[] = result.connections || [];
      return { connections: connections.length };
    }
    case "listSchemas":
      return { schemas: (result.schemas || []).length };
    case "listTables":
      return { tables: (result.tables || []).length };
    case "listViews":
      return { views: (result.views || []).length };
    case "listMaterializedViews":
      return { materializedViews: (result.materializedViews || []).length };
    case "listRoutines":
      return { routines: (result.routines || []).length };
    case "listTableColumns":
      return {
        schema: result.schema ?? null,
        name: result.name ?? null,
        entityType: result.entityType ?? null,
        columns: (result.columns || []).length,
      };
    case "executeQuery": {
      const results: any[] = result.results || [];
      return {
        statements: results.length,
        commands: results.map((r) => r?.command ?? null),
        rows: sum(results.map((r) => r?.rowCount)) ?? 0,
        totalRows: sum(results.map((r) => r?.totalRowCount)) ?? 0,
        truncated: results.some((r) => r?.truncated),
        affectedRows: sum(results.map((r) => r?.affectedRows)),
      };
    }
    case "requestAccess":
      // bks gets a token, which stays out of the log. An MCP client gets the access the user allowed.
      return typeof result.preset === "string" ? { preset: result.preset } : {};
    default:
      return {};
  }
}

function auditParams(request: JSONRPCRequest): Record<string, unknown> | null {
  if (!request?.params || typeof request.params !== "object") return null;
  const params: Record<string, unknown> = _.omit(request.params, "token");
  if (
    typeof params.sql === "string" &&
    params.sql.length > CLI_AUDIT_SQL_MAX_CHARS
  ) {
    params.sqlLength = params.sql.length;
    params.sql = params.sql.slice(0, CLI_AUDIT_SQL_MAX_CHARS);
    params.sqlTruncated = true;
  }
  return params;
}

export function hashToken(token: string | null): string | null {
  if (!token) {
    return null;
  }
  return crypto.createHash("sha256").update(token).digest("hex").slice(0, 12);
}

function tokenOf(request: JSONRPCRequest): string | null {
  const token = (request?.params as { token?: unknown } | null | undefined)
    ?.token;
  return typeof token === "string" ? token : null;
}

type AuditedCall = Pick<CliRequestContext, "request" | "client" | "startedAt" | "mcp">;

export function buildStartedEntry(
  call: AuditedCall,
  now: Date = new Date(),
): CliActivityStarted {
  const sentName = (call.request.params as { clientName?: unknown } | undefined)
    ?.clientName;
  return {
    event: "started",
    time: now.toISOString(),
    requestId: call.request.id,
    method: call.request.method,
    clientId: call.client?.id ?? hashToken(tokenOf(call.request)),
    // request-access sends the name itself; later calls are named by their approval.
    clientName:
      call.client?.name ??
      call.mcp?.name ??
      (typeof sentName === "string" && sentName ? sentName : null),
    params: auditParams(call.request),
  };
}

export function buildEndedEntry(
  call: AuditedCall,
  response: JSONRPCResponse | null,
  now: Date = new Date(),
): CliActivityEnded {
  const failed = response !== null && "error" in response;
  const entry: CliActivityEnded = {
    ...buildStartedEntry(call, now),
    event: "ended",
    ok: !failed,
    durationMs: Math.max(0, now.getTime() - call.startedAt),
  };
  if (failed) {
    entry.error = {
      code: response.error.data?.code ?? "INTERNAL",
      message: response.error.message ?? "",
    };
  } else if (response) {
    entry.result = summarizeResult(entry.method, response.result);
  }
  return entry;
}
