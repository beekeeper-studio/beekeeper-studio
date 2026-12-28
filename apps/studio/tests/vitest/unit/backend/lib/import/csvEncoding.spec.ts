import fs from 'fs'
import os from 'os'
import path from 'path'
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import CSVImporter from '@commercial/backend/lib/import/formats/csv'

function createTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'bks-csv-encoding-'))
}

function encodeUtf16LEWithBom(text: string): Buffer {
  return Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')])
}

function encodeUtf16BEWithBom(text: string): Buffer {
  const le = Buffer.from(text, 'utf16le')
  const be = Buffer.alloc(le.length)
  for (let i = 0; i < le.length; i += 2) {
    be[i] = le[i + 1]
    be[i + 1] = le[i]
  }
  return Buffer.concat([Buffer.from([0xfe, 0xff]), be])
}

function createImporter(filePath: string, connection: any = {}) {
  const options = {
    fileName: filePath,
    columnDelimeter: ',',
    quoteCharacter: '"',
    escapeCharacter: '"',
    newlineCharacter: '',
    nullableValues: ['NULL', ''],
    trimWhitespaces: false,
    truncateTable: false,
    runAsUpsert: false,
    useHeaders: true,
    fileType: 'csv',
    table: { name: 'cities', schema: null },
    importMap: [
      { fileColumn: 'id', tableColumn: 'id' },
      { fileColumn: 'city', tableColumn: 'city' },
    ],
    sheet: null,
  }
  const importer = new CSVImporter(filePath, options, connection, options.table)
  importer.importScriptOptions.storeValues = { ...options }
  return importer
}

describe('CSVImporter encoding handling', () => {
  let tmpDir: string

  beforeEach(() => {
    tmpDir = createTempDir()
  })

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  test('imports valid UTF-8 CSV cleanly', async () => {
    const filePath = path.join(tmpDir, 'utf8.csv')
    fs.writeFileSync(filePath, Buffer.from('id,city\n1,Málaga\n2,Zürich\n', 'utf8'))

    const importer = createImporter(filePath)
    const preview: any = await importer.getPreview()

    expect(preview.meta.fields).toEqual(['id', 'city'])
    expect(preview.data).toEqual([
      { id: '1', city: 'Málaga' },
      { id: '2', city: 'Zürich' },
    ])
  })

  test('imports UTF-8 CSV with BOM cleanly without BOM in header', async () => {
    const filePath = path.join(tmpDir, 'utf8-bom.csv')
    fs.writeFileSync(
      filePath,
      Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('id,city\n1,Málaga\n', 'utf8')])
    )

    const importer = createImporter(filePath)
    const preview: any = await importer.getPreview()

    expect(preview.meta.fields).toEqual(['id', 'city'])
    expect(preview.data).toEqual([{ id: '1', city: 'Málaga' }])
  })

  test('imports UTF-16LE CSV with BOM cleanly', async () => {
    const filePath = path.join(tmpDir, 'utf16le.csv')
    fs.writeFileSync(filePath, encodeUtf16LEWithBom('id,city\r\n1,Málaga\r\n2,São Paulo\r\n'))

    const importer = createImporter(filePath)
    const preview: any = await importer.getPreview()

    expect(preview.meta.fields).toEqual(['id', 'city'])
    expect(preview.data).toEqual([
      { id: '1', city: 'Málaga' },
      { id: '2', city: 'São Paulo' },
    ])
  })

  test('imports UTF-16BE CSV with BOM cleanly', async () => {
    const filePath = path.join(tmpDir, 'utf16be.csv')
    fs.writeFileSync(filePath, encodeUtf16BEWithBom('id,city\n1,Málaga\n'))

    const importer = createImporter(filePath)
    const preview: any = await importer.getPreview()

    expect(preview.meta.fields).toEqual(['id', 'city'])
    expect(preview.data).toEqual([{ id: '1', city: 'Málaga' }])
  })

  test('rejects Windows-1252 CSV instead of silently corrupting text in preview', async () => {
    const filePath = path.join(tmpDir, 'win1252.csv')
    // "id,city\n1,Málaga\n" encoded in Windows-1252 (á = 0xE1)
    const win1252 = Buffer.from([
      ...Buffer.from('id,city\n1,M', 'ascii'),
      0xe1,
      ...Buffer.from('laga\n', 'ascii'),
    ])
    fs.writeFileSync(filePath, win1252)

    const importer = createImporter(filePath)
    await expect(importer.getPreview()).rejects.toThrow(/UTF-8/i)
  })

  test('rejects Windows-1252 CSV during full import without writing corrupted rows', async () => {
    const filePath = path.join(tmpDir, 'win1252-full.csv')
    const win1252 = Buffer.from([
      ...Buffer.from('id,city\n1,M', 'ascii'),
      0xe1,
      ...Buffer.from('laga\n', 'ascii'),
    ])
    fs.writeFileSync(filePath, win1252)

    const mockConnection = {
      connectionType: 'sqlite',
      getImportSQL: vi.fn().mockResolvedValue('INSERT INTO cities VALUES (1, "x")'),
      importLineReadCommand: vi.fn().mockResolvedValue(undefined),
    }

    const importer = createImporter(filePath, mockConnection)
    const options = importer.getImporterOptions({ isPreview: false })

    await expect(importer.read(options, { connection: {} })).rejects.toThrow(/UTF-8/i)
    expect(mockConnection.importLineReadCommand).not.toHaveBeenCalled()
  })

  test('rejects UTF-32LE BOM with clear unsupported encoding error', async () => {
    const filePath = path.join(tmpDir, 'utf32le.csv')
    // UTF-32LE BOM (FF FE 00 00) followed by 'a' (61 00 00 00)
    fs.writeFileSync(filePath, Buffer.from([0xff, 0xfe, 0x00, 0x00, 0x61, 0x00, 0x00, 0x00]))

    const importer = createImporter(filePath)
    await expect(importer.getPreview()).rejects.toThrow(/UTF-32/i)
  })

  test('rejects UTF-32BE BOM with clear unsupported encoding error', async () => {
    const filePath = path.join(tmpDir, 'utf32be.csv')
    // UTF-32BE BOM (00 00 FE FF) followed by 'a' (00 00 00 61)
    fs.writeFileSync(filePath, Buffer.from([0x00, 0x00, 0xfe, 0xff, 0x00, 0x00, 0x00, 0x61]))

    const importer = createImporter(filePath)
    await expect(importer.getPreview()).rejects.toThrow(/UTF-32/i)
  })
})
