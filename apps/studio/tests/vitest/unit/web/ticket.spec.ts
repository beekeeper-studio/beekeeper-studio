import { describe, it, expect } from 'vitest'
import { signTicket, TicketVerifier, LaunchTicket } from '@commercial/web/engine/ticket'

const secret = 'test-secret'
const now = 1_800_000_000_000

function ticket(overrides: Partial<LaunchTicket> = {}): LaunchTicket {
  return {
    sub: 7, email: 'a@example.com', app: 'beekeeper-web', token: 'tok',
    workspace_id: 3, exp: now / 1000 + 60, jti: 'one', ...overrides,
  }
}

describe('launch tickets', () => {
  it('accepts a ticket signed with the shared secret, once', () => {
    const verifier = new TicketVerifier(secret, () => now)
    const signed = signTicket(ticket(), secret)

    expect(verifier.verify(signed).sub).toBe(7)
    expect(() => verifier.verify(signed)).toThrow('already used')
  })

  it('rejects a ticket signed with another secret', () => {
    const verifier = new TicketVerifier(secret, () => now)
    expect(() => verifier.verify(signTicket(ticket(), 'other'))).toThrow('signature')
  })

  it('rejects an expired ticket', () => {
    const verifier = new TicketVerifier(secret, () => now)
    expect(() => verifier.verify(signTicket(ticket({ exp: now / 1000 - 1 }), secret))).toThrow('expired')
  })

  it('rejects a tampered payload', () => {
    const verifier = new TicketVerifier(secret, () => now)
    const [h, , s] = signTicket(ticket(), secret).split('.')
    const body = Buffer.from(JSON.stringify(ticket({ sub: 1 }))).toString('base64url')
    expect(() => verifier.verify(`${h}.${body}.${s}`)).toThrow('signature')
  })
})
