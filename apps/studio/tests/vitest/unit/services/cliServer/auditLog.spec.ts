import { describe, it, expect } from 'vitest'
import { CLI_AUDIT_SQL_MAX_CHARS, buildEndedEntry, buildStartedEntry, hashToken, summarizeResult } from '@/services/cliServer/auditLog'
import type { JSONRPCRequest } from 'json-rpc-2.0'
import type { CliRequestContext } from '@/services/cliServer/types'

const now = new Date('2026-10-30T12:00:00.000Z')

function call(method: JSONRPCRequest['method'], params: JSONRPCRequest['params'] = {}, durationMs = 1): CliRequestContext {
  return { request: { jsonrpc: '2.0', id: '1', method, params }, startedAt: now.getTime() - durationMs, signal: new AbortController().signal, log: console }
}

describe('buildEndedEntry', () => {
  it('records a successful query with a summary instead of the rows', () => {
    const result = {
        results: [
          { command: 'SELECT', columns: ['id'], rows: [{ id: 1 }, { id: 2 }], rowCount: 2, totalRowCount: 20005, truncated: true, maxRows: 20000, affectedRows: 0 },
          { command: 'SELECT', columns: ['n'], rows: [{ n: 1 }], rowCount: 1, totalRowCount: 1, truncated: false, maxRows: 20000, affectedRows: 0 },
        ],
    }
    const entry = buildEndedEntry(
      call('executeQuery', { sql: 'select id from users; select 1 as n', connection: 'Local Dev', token: '17366' }, 13),
      { jsonrpc: '2.0', id: '1', result: result },
      now
    )
    expect(entry).toEqual({
      event: 'ended',
      time: '2026-10-30T12:00:00.000Z',
      requestId: '1',
      method: 'executeQuery',
      clientId: hashToken('17366'),
      clientName: null,
      params: { sql: 'select id from users; select 1 as n', connection: 'Local Dev' },
      ok: true,
      durationMs: 13,
      result: { statements: 2, commands: ['SELECT', 'SELECT'], rows: 3, totalRows: 20006, truncated: true, affectedRows: 0 },
    })
    expect(JSON.stringify(entry)).not.toContain('"rows":[')
  })

  it('records a successful table list with a summary instead of the tables', () => {
    const result = {
        tables: [
          { schema: 'public', name: 'customers', entityType: 'table' },
          { schema: 'public', name: 'invoices', entityType: 'table' },
          { schema: 'public', name: 'payroll', entityType: 'table' },
        ],
    }
    const entry = buildEndedEntry(call('listTables', { schema: 'public', token: '17366' }), { jsonrpc: '2.0', id: '1', result: result }, now)
    expect(entry.result).toEqual({ tables: 3 })
    const line = JSON.stringify(entry)
    for (const name of ['customers', 'invoices', 'payroll']) {
      expect(line).not.toContain(name)
    }
  })

  it('records errors with their code', () => {
    const entry = buildEndedEntry(
      call('listTables', { schema: 'public', token: '17366' }),
      { jsonrpc: '2.0', id: '1', error: { code: -32000, message: 'Approval for "Prod" was denied for Claude Code.', data: { name: 'CliError', code: 'APPROVAL_DENIED' } } },
      now
    )
    expect(entry.ok).toBe(false)
    expect(entry.error).toEqual({ code: 'APPROVAL_DENIED', message: 'Approval for "Prod" was denied for Claude Code.' })
    expect(entry.result).toBeUndefined()
    expect(entry.params).toEqual({ schema: 'public' })
  })

  it('names the client from request-access, which sends the name itself', () => {
    const entry = buildEndedEntry(call('requestAccess', { clientName: 'claude' }), { jsonrpc: '2.0', id: '1', result: { token: 'bks_1' } }, now)
    expect(entry.clientName).toBe('claude')
  })

  it('names later calls by their approved client', () => {
    const entry = buildEndedEntry(
      { ...call('listSchemas', { token: '17366' }), client: { name: 'claude' } as any },
      { jsonrpc: '2.0', id: '1', result: { schemas: [] } },
      now
    )
    expect(entry.clientName).toBe('claude')
  })

  it('cuts very long sql but keeps its length', () => {
    const sql = 'select ' + 'x'.repeat(CLI_AUDIT_SQL_MAX_CHARS * 2)
    const entry = buildEndedEntry(call('executeQuery', { sql, token: '17366' }), { jsonrpc: '2.0', id: '1', result: { results: [] } }, now)
    expect((entry.params.sql as string).length).toBe(CLI_AUDIT_SQL_MAX_CHARS)
    expect(entry.params.sqlLength).toBe(sql.length)
    expect(entry.params.sqlTruncated).toBe(true)
  })
})

describe('buildStartedEntry', () => {
  it('records the call without an outcome', () => {
    const entry = buildStartedEntry(call('executeQuery', { sql: 'select 1', token: '17366' }), now)
    expect(entry).toEqual({
      event: 'started',
      time: '2026-10-30T12:00:00.000Z',
      requestId: '1',
      method: 'executeQuery',
      clientId: hashToken('17366'),
      clientName: null,
      params: { sql: 'select 1' },
    })
  })
})

describe('summarizeResult', () => {
  it('summarizes each method', () => {
    expect(summarizeResult('listOpenConnections', { connections: [{}, {}] })).toEqual({ connections: 2 })
    expect(summarizeResult('listSchemas', { schemas: ['a', 'b'] })).toEqual({ schemas: 2 })
    expect(summarizeResult('listTables', { tables: [{}, {}, {}] })).toEqual({ tables: 3 })
    expect(summarizeResult('listTableColumns', { schema: null, name: 'users', entityType: 'table', columns: [{}, {}] })).toEqual({
      schema: null,
      name: 'users',
      entityType: 'table',
      columns: 2,
    })
    expect(summarizeResult('executeQuery', { results: [] })).toEqual({ statements: 0, commands: [], rows: 0, totalRows: 0, truncated: false, affectedRows: null })
    expect(summarizeResult('nope', { anything: true })).toEqual({})
    expect(summarizeResult('requestAccess', { token: 'bks_1' })).toEqual({})
    expect(summarizeResult('requestAccess', { token: 'bks_1', preset: 'full', access: { listSchemas: 'allow' } })).toEqual({ preset: 'full' })
    expect(summarizeResult('requestAccess', { preset: 'read-only', tools: { allowed: [], denied: [] } })).toEqual({ preset: 'read-only' })
    expect(summarizeResult('executeQuery', null)).toEqual({})
  })
})
