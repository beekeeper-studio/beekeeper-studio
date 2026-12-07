import { describe, it, expect } from 'vitest'
import { resolvePgSocket } from '@/lib/db/clients/postgresql/socketPath'

describe('resolvePgSocket', () => {
  it('adds the socket file to a directory', () => {
    expect(resolvePgSocket('/var/run/postgresql', 5432)).toEqual({
      directory: '/var/run/postgresql',
      port: 5432,
      file: '/var/run/postgresql/.s.PGSQL.5432',
    })
  })

  it('uses the configured port', () => {
    expect(resolvePgSocket('/tmp/pgsockets', 5433).file).toBe('/tmp/pgsockets/.s.PGSQL.5433')
  })

  it('falls back to 5432 without a port', () => {
    expect(resolvePgSocket('/tmp', null).file).toBe('/tmp/.s.PGSQL.5432')
    expect(resolvePgSocket('/tmp', '').port).toBe(5432)
  })

  it('splits a full socket file path, and its port wins', () => {
    expect(resolvePgSocket('/var/run/postgresql/.s.PGSQL.5433', 5432)).toEqual({
      directory: '/var/run/postgresql',
      port: 5433,
      file: '/var/run/postgresql/.s.PGSQL.5433',
    })
  })

  it('ignores trailing slashes', () => {
    expect(resolvePgSocket('/var/run/postgresql//', 5432).directory).toBe('/var/run/postgresql')
  })

  it('handles a socket in the root directory', () => {
    expect(resolvePgSocket('/.s.PGSQL.5432')).toEqual({
      directory: '/',
      port: 5432,
      file: '/.s.PGSQL.5432',
    })
    expect(resolvePgSocket('/', 5432).file).toBe('/.s.PGSQL.5432')
  })

  it('treats a lock file or other name as a directory', () => {
    expect(resolvePgSocket('/tmp/.s.PGSQL.5432.lock', 5432).directory).toBe('/tmp/.s.PGSQL.5432.lock')
  })
})
