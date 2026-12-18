import { randomBytes } from 'crypto'
import { LaunchTicket } from './ticket'

export interface Session {
  id: string
  ticket: LaunchTicket
  expiresAt: number
}

export const SESSION_COOKIE = 'bks_engine_session'
const SESSION_MS = 12 * 60 * 60 * 1000

/**
 * A browser's sign-in to the engine, made from a launch ticket and kept in a
 * cookie so reloading the page doesn't need a new ticket. In memory: an engine
 * restart signs everyone out, and they launch again from the Rails app.
 */
export class Sessions {
  private sessions = new Map<string, Session>()

  create(ticket: LaunchTicket): Session {
    const session = {
      id: randomBytes(32).toString('base64url'),
      ticket,
      expiresAt: Date.now() + SESSION_MS,
    }
    this.sessions.set(session.id, session)
    return session
  }

  fromCookieHeader(header: string | undefined): Session | null {
    const id = parseCookies(header)[SESSION_COOKIE]
    if (!id) return null
    const session = this.sessions.get(id)
    if (!session) return null
    if (session.expiresAt < Date.now()) {
      this.sessions.delete(id)
      return null
    }
    return session
  }

  destroy(id: string) {
    this.sessions.delete(id)
  }

  cookie(session: Session, secure: boolean): string {
    const parts = [
      `${SESSION_COOKIE}=${session.id}`,
      'Path=/',
      'HttpOnly',
      'SameSite=Lax',
      `Max-Age=${Math.floor(SESSION_MS / 1000)}`,
    ]
    if (secure) parts.push('Secure')
    return parts.join('; ')
  }
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const result: Record<string, string> = {}
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=')
    if (i < 0) continue
    result[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim())
  }
  return result
}
