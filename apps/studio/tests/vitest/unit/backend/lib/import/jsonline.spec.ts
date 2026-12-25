import fs from 'fs'
import os from 'os'
import path from 'path'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import JSONLineImporter from '@commercial/backend/lib/import/formats/jsonline'

const BATCH_SIZE = 450

describe('JSONLineImporter', () => {
  let dir: string
  // what ended up in the "database"
  let imported: any[]
  let connection: any

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bks-jsonl-'))
    imported = []
    connection = {
      connectionType: 'postgresql',
      getImportSQL: vi.fn(async (inserts: any[]) => inserts),
      importLineReadCommand: vi.fn(async (_table: any, inserts: any[]) => {
        inserts.forEach((insert) => imported.push(...insert.data))
      }),
    }
  })

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true })
  })

  function makeImporter(lines: string[]) {
    const fileName = path.join(dir, 'import.jsonl')
    fs.writeFileSync(fileName, lines.join('\n'))
    const options = {
      trimWhitespaces: false,
      nullableValues: [],
      importMap: [
        { fileColumn: 'id', tableColumn: 'id' },
        { fileColumn: 'name', tableColumn: 'full_name' },
      ],
    }
    const importer = new JSONLineImporter(fileName, options, connection, { name: 'people', schema: 'public' })
    importer.importScriptOptions = {
      storeValues: { runAsUpsert: true },
      executeOptions: { multiple: false },
    }
    return importer
  }

  const runImport = (importer: any) => importer.read({ isPreview: false }, { connection: 'conn' })
  const objectLines = (count: number) =>
    Array.from({ length: count }, (_v, i) => JSON.stringify({ id: i + 1, name: `n${i + 1}` }))
  const expectedRows = (count: number) =>
    Array.from({ length: count }, (_v, i) => ({ id: i + 1, full_name: `n${i + 1}` }))
  const batchSizes = () => connection.getImportSQL.mock.calls.map(([inserts]) => inserts[0].data.length)

  it('runs one query per batch, including the remainder, and keeps the row order', async () => {
    const count = BATCH_SIZE * 2 + 5
    await runImport(makeImporter(objectLines(count)))

    expect(batchSizes()).toEqual([BATCH_SIZE, BATCH_SIZE, 5])
    expect(connection.importLineReadCommand).toHaveBeenCalledTimes(3)
    expect(imported).toEqual(expectedRows(count))

    const [inserts, table, schema, runAsUpsert] = connection.getImportSQL.mock.calls[0]
    expect(inserts).toHaveLength(1)
    expect(inserts[0]).toMatchObject({ table: 'people', schema: 'public' })
    expect([table, schema, runAsUpsert]).toEqual(['people', 'public', true])
    expect(connection.importLineReadCommand.mock.calls[0][2].executeOptions)
      .toEqual({ multiple: true, connection: 'conn' })
  })

  it('does not run an empty query when the rows fill the last batch exactly', async () => {
    await runImport(makeImporter(objectLines(BATCH_SIZE)))

    expect(batchSizes()).toEqual([BATCH_SIZE])
    expect(imported).toEqual(expectedRows(BATCH_SIZE))
  })

  it('leaves blank lines out of the batch', async () => {
    const [first, second, third] = objectLines(3)
    await runImport(makeImporter(['', first, '', second, third, '', '']))

    expect(connection.getImportSQL).toHaveBeenCalledTimes(1)
    expect(imported).toEqual(expectedRows(3))
  })

  it('leaves the header line of array-style files out, also after a preview', async () => {
    const importer = makeImporter(['["id","name"]', '[1,"n1"]', '[2,"n2"]'])
    const rows = [{ id: 1, name: 'n1' }, { id: 2, name: 'n2' }]

    // the UI previews the file more than once, then imports with the same importer
    expect((await importer.getPreview()).data).toEqual(rows)
    expect((await importer.getPreview()).data).toEqual(rows)
    await runImport(importer)

    expect(connection.getImportSQL).toHaveBeenCalledTimes(1)
    expect(imported).toEqual(expectedRows(2))
  })

  it('keeps the header line of array-style files separate between overlapping previews', async () => {
    const importer = makeImporter(['["id","name"]', '[1,"n1"]', '[2,"n2"]'])
    const rows = [{ id: 1, name: 'n1' }, { id: 2, name: 'n2' }]

    const previews = await Promise.all([importer.getPreview(), importer.getPreview()])

    expect(previews.map(({ data }) => data)).toEqual([rows, rows])
  })

  it('passes one insert object per row for firebird', async () => {
    connection.connectionType = 'firebird'
    const count = BATCH_SIZE + 2
    await runImport(makeImporter(objectLines(count)))

    const calls = connection.getImportSQL.mock.calls.map(([inserts]) => inserts)
    expect(calls.map((inserts) => inserts.length)).toEqual([BATCH_SIZE, 2])
    expect(calls.flat().every((insert) => insert.data.length === 1 && insert.table === 'people')).toBe(true)
    expect(imported).toEqual(expectedRows(count))
  })

  it('previews the first 10 rows without running queries', async () => {
    const preview = await makeImporter(objectLines(BATCH_SIZE + 1)).getPreview()

    expect(preview.meta.fields).toEqual(['id', 'name'])
    expect(preview.data).toEqual(objectLines(10).map((line) => JSON.parse(line)))
    expect(connection.getImportSQL).not.toHaveBeenCalled()
    expect(connection.importLineReadCommand).not.toHaveBeenCalled()
  })

  it.each([
    ['a full batch', BATCH_SIZE * 3, 2],
    ['the remainder', BATCH_SIZE + 1, 2],
  ])('rejects and stops when %s fails after an earlier batch succeeded', async (_name, count, failingCall) => {
    const succeed = connection.importLineReadCommand.getMockImplementation()
    connection.importLineReadCommand.mockImplementation(async (...args: any[]) => {
      if (connection.importLineReadCommand.mock.calls.length === failingCall) {
        throw new Error('duplicate key')
      }
      return succeed(...args)
    })

    await expect(runImport(makeImporter(objectLines(count)))).rejects.toThrow('duplicate key')
    expect(connection.importLineReadCommand).toHaveBeenCalledTimes(failingCall)
    expect(imported).toEqual(expectedRows(BATCH_SIZE))
  })

  it('rejects when a line in a later batch is not valid JSON', async () => {
    const lines = [...objectLines(BATCH_SIZE + 1), '{ not json']

    await expect(runImport(makeImporter(lines))).rejects.toThrow('SyntaxError')
    expect(imported).toEqual(expectedRows(BATCH_SIZE))
  })
})
