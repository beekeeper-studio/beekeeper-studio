import { describe, expect, it, vi } from 'vitest'
vi.mock('@/common/platform_info', () => ({
  default: {
    platform: 'linux', resourcesPath: '.',
    env: { development: false, test: true, production: false }
  }
}))
import { BasicDatabaseClient } from '@/lib/db/clients/BasicDatabaseClient'
import { DatabaseElement } from '@/lib/db/types'

function makeClient() {
  const client = Object.create(BasicDatabaseClient.prototype) as BasicDatabaseClient<any> & {
    db: string
    dropElement: ReturnType<typeof vi.fn>
  }
  client.db = 'current'
  client.dropElement = vi.fn().mockResolvedValue(undefined)
  return client
}

describe('BasicDatabaseClient.dropDatabases', () => {
  it('drops multiple databases and returns a success result for each', async () => {
    const client = makeClient()
    const results = await client.dropDatabases(['first', 'second'])
    expect(client.dropElement).toHaveBeenNthCalledWith(1, 'first', DatabaseElement.DATABASE)
    expect(client.dropElement).toHaveBeenNthCalledWith(2, 'second', DatabaseElement.DATABASE)
    expect(results).toEqual([{ name: 'first' }, { name: 'second' }])
  })

  it('continues after a failure and returns individual success and error results', async () => {
    const client = makeClient()
    client.dropElement
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('permission denied'))
      .mockRejectedValueOnce('driver unavailable')
      .mockResolvedValueOnce(undefined)

    const results = await client.dropDatabases(['first', 'second', 'third', 'fourth'])

    expect(client.dropElement).toHaveBeenCalledTimes(4)
    expect(results).toEqual([
      { name: 'first' },
      { name: 'second', error: 'permission denied' },
      { name: 'third', error: 'driver unavailable' },
      { name: 'fourth' }
    ])
  })

  it('refuses to drop the database currently used by the client and continues processing', async () => {
    const client = makeClient()
    const results = await client.dropDatabases(['current', 'next'])

    expect(client.dropElement).toHaveBeenCalledTimes(1)
    expect(client.dropElement).toHaveBeenCalledWith('next', DatabaseElement.DATABASE)
    expect(results).toEqual([
      { name: 'current', error: 'Cannot drop the database you are connected to' },
      { name: 'next' }
    ])
  })
})
