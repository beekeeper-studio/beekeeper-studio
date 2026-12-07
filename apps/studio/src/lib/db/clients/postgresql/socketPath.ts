// PostgreSQL names its socket file `.s.PGSQL.<port>` inside a socket directory.
// libpq and node-postgres take the directory and the port. An SSH tunnel needs
// the file itself. The socket field accepts either form, so this resolves both.
//
// The path can be on the far side of an SSH tunnel, so it is split on `/` by
// hand: `path` would use `\` on Windows.

const SOCKET_FILE = /^\.s\.PGSQL\.(\d+)$/
const DEFAULT_PORT = 5432

export interface PgSocket {
  /** The directory that holds the socket. This is what libpq calls the host. */
  directory: string
  port: number
  /** Full path of the socket file. */
  file: string
}

export function resolvePgSocket(socketPath: string, port?: number | string | null): PgSocket {
  const trimmed = socketPath.replace(/\/+$/, '')
  const slash = trimmed.lastIndexOf('/')
  const match = trimmed.slice(slash + 1).match(SOCKET_FILE)

  const directory = match ? trimmed.slice(0, slash) : trimmed
  const socketPort = match ? Number(match[1]) : Number(port) || DEFAULT_PORT

  return {
    directory: directory || '/',
    port: socketPort,
    file: `${directory}/.s.PGSQL.${socketPort}`,
  }
}
