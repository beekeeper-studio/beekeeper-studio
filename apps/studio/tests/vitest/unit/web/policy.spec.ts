import { describe, it, expect } from 'vitest'
import { checkRequest } from '@commercial/web/engine/policy'

describe('web engine request policy', () => {
  it('lets database work through', () => {
    expect(() => checkRequest('conn/listTables', {})).not.toThrow()
    expect(() => checkRequest('query/execute', {})).not.toThrow()
    expect(() => checkRequest('conn/create', { config: { connectionType: 'postgresql', host: 'db' } })).not.toThrow()
  })

  it('refuses handlers that touch the server', () => {
    for (const name of ['file/readSqlFile', 'backup/runCommand', 'export/add', 'import/init', 'aws/getProfiles', 'config/writeUserValue']) {
      expect(() => checkRequest(name, {}), name).toThrow("isn't available")
    }
  })

  it('refuses connections that read server files', () => {
    expect(() => checkRequest('conn/create', { config: { connectionType: 'sqlite', defaultDatabase: '/etc/passwd' } })).toThrow()
    expect(() => checkRequest('conn/test', { config: { connectionType: 'postgresql', sslCaFile: '/x' } })).toThrow()
    expect(() => checkRequest('conn/create', { config: { connectionType: 'libsql', libsqlOptions: { mode: 'file' } } })).toThrow()
    expect(() => checkRequest('conn/create', { config: { connectionType: 'mysql', sshEnabled: true, sshMode: 'agent' } })).toThrow()
  })
})
