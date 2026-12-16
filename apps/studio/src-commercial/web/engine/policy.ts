/**
 * What a browser session may ask a worker to do. On desktop every handler
 * acts on the user's own machine; in the web engine they act on the server,
 * so anything that reads or writes server files, runs server binaries, or
 * changes server-wide config is refused until it has a browser-side design
 * (uploads, downloads).
 */

const BLOCKED_PREFIXES = [
  'file/',      // reads a path on the server
  'backup/',    // runs pg_dump and friends on the server
  'cli/',
  'aws/',       // reads ~/.aws on the server
  'dev/',
  'import/',    // imports from a server file path
  'export/',    // writes to a server file path
  'temp/',
  'driverDep/', // downloads native drivers onto the server
]

const BLOCKED_HANDLERS = new Set([
  'config/writeUserValue',
  'workspace/importQueryDirectory',
  'workspace/importQueries',
  'workspace/importConnectionsDirectory',
  'workspace/importConnections',
])

/** Connection types that open a file rather than a network database. */
const FILE_DATABASES = new Set(['sqlite', 'duckdb'])

const FILE_FIELDS = ['sshKeyfile', 'sshBastionKeyfile', 'sslCaFile', 'sslCertFile', 'sslKeyFile']

export class PolicyError extends Error {
  name = 'PolicyError'
}

function checkConnection(config: any) {
  if (!config || typeof config !== 'object') return
  if (FILE_DATABASES.has(config.connectionType)) {
    throw new PolicyError(`${config.connectionType} connections open a file, which isn't available in the browser version yet`)
  }
  if (config.connectionType === 'libsql' && config.libsqlOptions?.mode !== 'url') {
    throw new PolicyError('Only remote LibSQL databases are available in the browser version')
  }
  if (config.connectionType === 'sqlanywhere' && config.sqlAnywhereOptions?.mode === 'file') {
    throw new PolicyError('SQL Anywhere database files aren\'t available in the browser version')
  }
  if (config.socketPathEnabled) {
    throw new PolicyError('Socket connections aren\'t available in the browser version')
  }
  for (const field of FILE_FIELDS) {
    if (config[field]) {
      throw new PolicyError('Key and certificate files aren\'t available in the browser version yet')
    }
  }
  if (config.sshEnabled && config.sshMode === 'agent') {
    throw new PolicyError('SSH agent auth isn\'t available in the browser version. Use a password instead')
  }
}

/** Throws a PolicyError if the handler call isn't allowed from a browser. */
export function checkRequest(name: string, args: any) {
  if (typeof name !== 'string') throw new PolicyError('Invalid request')
  if (BLOCKED_HANDLERS.has(name) || BLOCKED_PREFIXES.some((p) => name.startsWith(p))) {
    throw new PolicyError(`${name} isn't available in the browser version`)
  }
  if (name === 'conn/create' || name === 'conn/test') {
    checkConnection(args?.config)
  }
}
