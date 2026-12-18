import { describe, it, expect } from 'vitest'
import { encode, decode } from '@commercial/web/shared/wireCodec'

describe('web wire codec', () => {
  it('keeps the types a MessagePort would keep', () => {
    const value = {
      date: new Date('2026-01-02T03:04:05.678Z'),
      big: 9007199254740993n,
      bytes: new Uint8Array([0, 1, 254, 255]),
      nan: NaN,
      inf: -Infinity,
      sparse: [1, undefined, 3],
      map: new Map([['a', 1]]),
      set: new Set(['x']),
      nested: { rows: [{ id: 1, at: new Date(0) }] },
    }

    const result = decode(encode(value))

    expect(result.date).toBeInstanceOf(Date)
    expect(result.date.toISOString()).toBe('2026-01-02T03:04:05.678Z')
    expect(result.big).toBe(9007199254740993n)
    expect(Array.from(result.bytes)).toEqual([0, 1, 254, 255])
    expect(result.nan).toBeNaN()
    expect(result.inf).toBe(-Infinity)
    expect(result.sparse).toEqual([1, undefined, 3])
    expect(result.map.get('a')).toBe(1)
    expect(result.set.has('x')).toBe(true)
    expect(result.nested.rows[0].at).toBeInstanceOf(Date)
  })

  it('round-trips Buffers as bytes', () => {
    const result = decode(encode({ b: Buffer.from('hello') }))
    expect(Buffer.from(result.b).toString()).toBe('hello')
  })
})
