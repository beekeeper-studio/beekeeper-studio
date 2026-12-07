// Pure helpers for Oracle connection strings, shared by the client (connect time) and the
// connection form (paste handling), so it must not import the driver.

// SQL*Plus style `user/password@connect_identifier`. node-oracledb does not read credentials
// out of the connect string, so they are split off here. `/@connect_identifier` is the
// SQL*Plus spelling of external (wallet or OS) authentication.
//
// Descriptors and URLs are left alone: neither `(DESCRIPTION=...)` nor `tcps://host/service`
// has a user before the first slash. The split is at the first `@` after the password, so an
// `@` later in the identifier survives. A password holding `@` or `/` must be double-quoted,
// as in SQL*Plus -- which also keeps `host/service?wallet_location=/a@b` from being split.
export interface OracleConnectionStringParts {
  connectString: string
  user?: string
  password?: string
  externalAuth?: boolean
}

const ORACLE_CREDENTIALS = /^([^\s@:()=/"]+)\/(?:"([^"]*)"|([^\s@/?"]+))@(.+)$/s

export function splitOracleConnectionString(raw?: string): OracleConnectionStringParts {
  const value = (raw || '').trim()
  if (value.startsWith('/@') && value.length > 2) {
    return { connectString: value.slice(2).trim(), externalAuth: true }
  }
  const match = ORACLE_CREDENTIALS.exec(value)
  if (!match) return { connectString: value }
  return { connectString: match[4].trim(), user: match[1], password: match[2] ?? match[3] }
}

// What the connection string, User and Password fields should hold after `pasted` replaces
// the selection [selectionStart, selectionEnd) of `current`, or null when the result carries
// no credentials and the paste should go ahead untouched.
export function applyOracleConnectionStringPaste(
  current: string,
  selectionStart: number,
  selectionEnd: number,
  pasted: string
): { connectString: string, user: string, password: string } | null {
  const before = (current || '').slice(0, selectionStart)
  const after = (current || '').slice(selectionEnd)
  const { connectString, user, password } = splitOracleConnectionString(`${before}${pasted || ''}${after}`)
  if (!user || !password) return null
  return { connectString, user, password }
}

export function oracleConnectionStringHasPassword(raw?: string): boolean {
  return !!splitOracleConnectionString(raw).password
}
