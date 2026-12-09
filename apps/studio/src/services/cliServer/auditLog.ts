import crypto from 'crypto'
import _ from 'lodash'
import { redactMessage } from '@/lib/log/redact'
import { Request } from '@beekeeperstudio/rpc'
import { RequestHandledEvent } from '@beekeeperstudio/rpc/internal'
import { getConnectedStates } from '@/handlers/handlerState'

export interface CliAuditEntry {
  time: string
  method: string | null
  /** A hash of the client's token, so the token itself never reaches the log. */
  tokenHash: string | null
  /** The client's name, as the bks command detected it. Null when it isn't known yet. */
  clientName: string | null
  /** The params as received, SQL included (cut at CLI_AUDIT_SQL_MAX_CHARS). */
  params: Record<string, unknown> | null
  ok: boolean
  durationMs: number
  responseBytes: number
  error?: { code: string; message: string }
  /** Per-command summary of the response. Never the data itself. */
  result?: Record<string, unknown>
}

export const CLI_LOG_FILE_NAME = 'cli.log'
export const CLI_AUDIT_SQL_MAX_CHARS = 10000

function sum(values: unknown[]): number | null {
  const numbers = values.filter((v): v is number => typeof v === 'number')
  return numbers.length ? numbers.reduce((a, b) => a + b, 0) : null
}

export function summarizeResult(method: string | null, result: any): Record<string, unknown> {
  if (!result || typeof result !== 'object') return {}
  switch (method) {
    case 'getConnections': {
      const connections: any[] = result.connections || []
      return { connections: connections.length }
    }
    case 'getSchemas':
      return { schemas: (result.schemas || []).length }
    case 'getEntities':
      return {
        schema: result.schema ?? null,
        entities: (result.entities || []).length,
        warnings: (result.warnings || []).length,
      }
    case 'getTableStructure':
      return {
        schema: result.schema ?? null,
        name: result.name ?? null,
        entityType: result.entityType ?? null,
        columns: (result.columns || []).length,
        warnings: (result.warnings || []).length,
      }
    case 'runQuery': {
      const results: any[] = result.results || []
      return {
        statements: results.length,
        commands: results.map((r) => r?.command ?? null),
        rows: sum(results.map((r) => r?.rowCount)) ?? 0,
        totalRows: sum(results.map((r) => r?.totalRowCount)) ?? 0,
        truncated: results.some((r) => r?.truncated),
        affectedRows: sum(results.map((r) => r?.affectedRows)),
      }
    }
    default:
      return {}
  }
}

function auditParams(request: Request | null): Record<string, unknown> | null {
  if (!request?.args || typeof request.args !== 'object') return null
  const params: Record<string, unknown> = _.omit(request.args, 'token')
  if (typeof params.sql === 'string' && params.sql.length > CLI_AUDIT_SQL_MAX_CHARS) {
    params.sqlLength = params.sql.length
    params.sql = params.sql.slice(0, CLI_AUDIT_SQL_MAX_CHARS)
    params.sqlTruncated = true
  }
  return params
}

export function hashToken(token: string | null): string | null {
  if (!token) {
    return null
  }
  return crypto.createHash('sha256').update(token).digest('hex').slice(0, 12)
}

function tokenOf(request: Request | null): string | null {
  const token = (request?.args as { token?: unknown } | null | undefined)?.token
  return typeof token === 'string' ? token : null
}

export function buildAuditEntry(
  event: RequestHandledEvent,
  now: Date = new Date(),
  clientName: string | null = null
): CliAuditEntry {
  const method = typeof event.request?.name === 'string' ? event.request.name : null
  const entry: CliAuditEntry = {
    time: now.toISOString(),
    method,
    tokenHash: hashToken(tokenOf(event.request)),
    clientName,
    params: auditParams(event.request),
    ok: event.response?.type === 'reply',
    durationMs: Math.max(0, Math.round(event.durationMs)),
    responseBytes: event.responseBytes,
  }
  if (event.response?.type === 'reply') {
    const result: any = event.response.data
    entry.result = summarizeResult(method, result)
  } else if (event.response?.type === 'error') {
    entry.error = { code: event.response.errorCode ?? 'INTERNAL', message: String(event.response.error ?? '') }
  }
  return entry
}

export interface CliAuditSink {
  write(line: string): void
}

/** Writes one JSON line per CLI request. Never throws into the server. */
export class CliAuditLog {
  constructor(
    private readonly sink: CliAuditSink,
    private readonly onError: (error: unknown) => void = () => undefined
  ) {}

  record(event: RequestHandledEvent): CliAuditEntry | null {
    try {
      const entry = buildAuditEntry(event, new Date(), this.clientNameOf(event))
      // Same redaction as the other log files, in case a value with a
      // sensitive looking key ever ends up in the arguments.
      const [redacted] = redactMessage({ data: [entry] } as any).data
      this.sink.write(JSON.stringify(redacted))
      return entry
    } catch (error) {
      this.onError(error)
      return null
    }
  }

  /** request-access sends the name itself; later calls only carry the id. */
  private clientNameOf(event: RequestHandledEvent): string | null {
    const sent = (event.request?.args as { clientName?: unknown } | null | undefined)?.clientName
    if (typeof sent === 'string' && sent) {
      return sent
    }
    const token = tokenOf(event.request)
    if (!token) {
      return null
    }
    for (const connectionState of getConnectedStates()) {
      const client = connectionState.approvedCliClients.find((c) => c.token === token)
      if (client) {
        return client.name
      }
    }
    return null
  }
}

interface ElectronLogLike {
  create(options: { logId: string }): any
}

export interface ElectronLogSink extends CliAuditSink {
  /** Where the entries go, once the first one is written. */
  filePath(): string | null
}

/**
 * A separate logger instance so the entries land in their own file,
 * next to main.log and utility.log, with the usual rotation.
 */
export function createElectronLogSink(rawLog: ElectronLogLike): ElectronLogSink {
  const logger = rawLog.create({ logId: 'bks-cli' })
  for (const [name, transport] of Object.entries<any>(logger.transports || {})) {
    if (transport && name !== 'file') transport.level = false
  }
  const file = logger.transports.file
  file.level = 'info'
  file.fileName = CLI_LOG_FILE_NAME
  file.format = '{text}'
  file.maxSize = 10 * 1024 * 1024
  return {
    write(line: string) {
      logger.info(line)
    },
    filePath() {
      try {
        return file.getFile()?.path ?? null
      } catch {
        return null
      }
    },
  }
}
