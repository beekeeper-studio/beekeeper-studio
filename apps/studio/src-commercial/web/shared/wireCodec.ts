/**
 * JSON for the browser <-> engine WebSocket that keeps the types a
 * MessagePort's structured clone keeps on desktop: query results carry
 * Dates, BigInts, binary cells and NaN/Infinity, which plain JSON loses or
 * refuses.
 */

const TAG = '__bksWire'

function toBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64')
  }
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + 0x8000)))
  }
  return btoa(binary)
}

function fromBase64(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(b64, 'base64')
  }
  const binary = atob(b64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

export function encode(value: unknown): string {
  return JSON.stringify(value, function (key, v) {
    // `this[key]` is the value before toJSON ran (Date and Buffer define one)
    const raw = this[key]
    if (raw instanceof Date) return { [TAG]: 'Date', v: isNaN(raw.getTime()) ? null : raw.toISOString() }
    if (typeof raw === 'bigint') return { [TAG]: 'BigInt', v: raw.toString() }
    if (raw instanceof Uint8Array) return { [TAG]: 'Bytes', v: toBase64(raw) }
    if (raw instanceof ArrayBuffer) return { [TAG]: 'Bytes', v: toBase64(new Uint8Array(raw)) }
    if (typeof raw === 'number' && !Number.isFinite(raw)) return { [TAG]: 'Number', v: String(raw) }
    if (raw === undefined && Array.isArray(this)) return { [TAG]: 'Undefined' }
    if (raw instanceof Map) return { [TAG]: 'Map', v: Array.from(raw.entries()) }
    if (raw instanceof Set) return { [TAG]: 'Set', v: Array.from(raw.values()) }
    return v
  })
}

export function decode<T = any>(text: string): T {
  const undefinedMarker = {}
  const result = JSON.parse(text, (_key, v) => {
    if (v && typeof v === 'object' && typeof v[TAG] === 'string') {
      switch (v[TAG]) {
        case 'Date': return v.v === null ? new Date(NaN) : new Date(v.v)
        case 'BigInt': return BigInt(v.v)
        case 'Bytes': return fromBase64(v.v)
        case 'Number': return Number(v.v)
        case 'Undefined': return undefinedMarker
        case 'Map': return new Map(v.v)
        case 'Set': return new Set(v.v)
      }
    }
    if (Array.isArray(v)) {
      for (let i = 0; i < v.length; i++) if (v[i] === undefinedMarker) v[i] = undefined
    }
    return v
  })
  return result
}
