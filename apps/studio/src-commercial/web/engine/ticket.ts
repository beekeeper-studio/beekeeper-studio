import { createHmac, timingSafeEqual } from 'crypto'

/**
 * A launch ticket: a short-lived HS256 JWT that the Rails app signs when a
 * signed-in user opens Beekeeper Studio in the browser. It names the user and
 * carries the API token the app uses for that user's workspace (the same
 * email/app/token headers the desktop app sends).
 */
export interface LaunchTicket {
  /** Rails user id. Each user gets their own worker and data directory. */
  sub: number
  email: string
  /** AppToken app name and its token, for the Rails API. */
  app: string
  token: string
  /** Workspace to open, if the user launched from one. */
  workspace_id?: number
  exp: number
  /** One-time id, so a ticket can't be replayed. */
  jti: string
}

export class TicketError extends Error {}

function b64url(buf: Buffer): string {
  return buf.toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')
}

function fromB64url(s: string): Buffer {
  return Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64')
}

export function signTicket(payload: LaunchTicket, secret: string): string {
  const header = b64url(Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })))
  const body = b64url(Buffer.from(JSON.stringify(payload)))
  const sig = b64url(createHmac('sha256', secret).update(`${header}.${body}`).digest())
  return `${header}.${body}.${sig}`
}

export class TicketVerifier {
  private used = new Map<string, number>()

  constructor(private secret: string, private now = () => Date.now()) {}

  verify(ticket: string): LaunchTicket {
    if (typeof ticket !== 'string') throw new TicketError('No ticket')
    const parts = ticket.split('.')
    if (parts.length !== 3) throw new TicketError('Malformed ticket')
    const [header, body, sig] = parts

    const { alg } = JSON.parse(fromB64url(header).toString('utf8'))
    if (alg !== 'HS256') throw new TicketError('Unsupported ticket algorithm')

    const expected = createHmac('sha256', this.secret).update(`${header}.${body}`).digest()
    const given = fromB64url(sig)
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
      throw new TicketError('Invalid ticket signature')
    }

    const payload: LaunchTicket = JSON.parse(fromB64url(body).toString('utf8'))
    const nowSec = Math.floor(this.now() / 1000)
    if (!payload.exp || payload.exp < nowSec) throw new TicketError('Ticket expired')
    if (!payload.sub || !payload.email || !payload.token || !payload.app || !payload.jti) {
      throw new TicketError('Ticket is missing claims')
    }

    this.forgetExpired(nowSec)
    if (this.used.has(payload.jti)) throw new TicketError('Ticket already used')
    this.used.set(payload.jti, payload.exp)

    return payload
  }

  private forgetExpired(nowSec: number) {
    for (const [jti, exp] of this.used) {
      if (exp < nowSec) this.used.delete(jti)
    }
  }
}
