import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from 'fs'
import os from 'os'
import path from 'path'
import CsvImporter from '@commercial/backend/lib/import/formats/csv'
import { ImportEncodings } from '@/lib/import/encodings'

const UTF8_BOM = Buffer.from([0xef, 0xbb, 0xbf])
const UTF16LE_BOM = Buffer.from([0xff, 0xfe])
const UTF16BE_BOM = Buffer.from([0xfe, 0xff])

const CSV = 'id,city\n1,Málaga\n2,Zürich\n'
const EXPECTED_ROWS = [
  { id: '1', city: 'Málaga' },
  { id: '2', city: 'Zürich' },
]

function utf16be(text: string): Buffer {
  return Buffer.from(text, 'utf16le').swap16()
}

describe('ImportEncodings', () => {
  it('lists only encodings the decoder supports', () => {
    for (const { value } of ImportEncodings) {
      expect(() => new TextDecoder(value, { fatal: true }), value).not.toThrow()
    }
  })
})

describe('CsvImporter file encoding', () => {
  let dir: string

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bks-csv-encoding-'))
  })

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true })
  })

  function writeFile(name: string, ...parts: Buffer[]): string {
    const file = path.join(dir, name)
    fs.writeFileSync(file, Buffer.concat(parts))
    return file
  }

  function makeImporter(file: string, encoding: string | null = null) {
    const imported: Record<string, any>[] = []
    const connection = {
      connectionType: 'sqlite',
      getImportSQL: async (importData: { data: Record<string, any>[] }[]) => {
        importData.forEach(({ data }) => imported.push(...data))
        return 'sql'
      },
      importLineReadCommand: async () => null,
    } as any
    const options = {
      fileName: file,
      fileType: 'csv',
      columnDelimeter: ',',
      quoteCharacter: '"',
      escapeCharacter: '"',
      newlineCharacter: '',
      useHeaders: true,
      trimWhitespaces: false,
      nullableValues: [],
      importMap: [
        { fileColumn: 'id', tableColumn: 'id' },
        { fileColumn: 'city', tableColumn: 'city' },
      ],
      encoding,
    }
    const importer = new CsvImporter(file, options, connection, { name: 'cities', schema: null } as any)
    importer.importScriptOptions = {
      storeValues: { runAsUpsert: false },
      executeOptions: { multiple: true },
    }
    return { importer, imported }
  }

  async function runImport(file: string, encoding: string | null = null) {
    const { importer, imported } = makeImporter(file, encoding)
    const result = await importer.read(importer.getImporterOptions({ isPreview: false }), { connection: {} })
    return { result, imported }
  }

  describe('auto detection', () => {
    it('imports a UTF-8 file', async () => {
      const file = writeFile('utf8.csv', Buffer.from(CSV, 'utf8'))
      const { imported } = await runImport(file)
      expect(imported).toEqual(EXPECTED_ROWS)
    })

    it('imports a UTF-8 file with a byte order mark without leaking it into the first header', async () => {
      const file = writeFile('utf8-bom.csv', UTF8_BOM, Buffer.from(CSV, 'utf8'))
      const { importer } = makeImporter(file)
      const preview: any = await importer.getPreview()
      expect(preview.meta.fields).toEqual(['id', 'city'])

      const { imported } = await runImport(file)
      expect(imported).toEqual(EXPECTED_ROWS)
    })

    it('imports a UTF-16 LE file with a byte order mark', async () => {
      const file = writeFile('utf16le.csv', UTF16LE_BOM, Buffer.from(CSV, 'utf16le'))
      const { imported } = await runImport(file)
      expect(imported).toEqual(EXPECTED_ROWS)
    })

    it('imports a UTF-16 BE file with a byte order mark', async () => {
      const file = writeFile('utf16be.csv', UTF16BE_BOM, utf16be(CSV))
      const { imported } = await runImport(file)
      expect(imported).toEqual(EXPECTED_ROWS)
    })

    it('imports a Windows-1252 file without replacement characters', async () => {
      const file = writeFile('cp1252.csv', Buffer.from(CSV, 'latin1'))
      const { imported } = await runImport(file)
      expect(imported).toEqual(EXPECTED_ROWS)
    })

    it('reports UTF-8 for plain ASCII and valid UTF-8 files', async () => {
      const ascii = makeImporter(writeFile('ascii.csv', Buffer.from('id,city\n1,Malaga\n', 'ascii')))
      expect(await ascii.importer.detectEncoding()).toEqual({ encoding: 'utf-8', guessed: false })

      const utf8 = makeImporter(writeFile('utf8.csv', Buffer.from(CSV, 'utf8')))
      expect(await utf8.importer.detectEncoding()).toEqual({ encoding: 'utf-8', guessed: false })
    })

    it('reports the encoding named by a byte order mark', async () => {
      const utf8 = makeImporter(writeFile('utf8-bom.csv', UTF8_BOM, Buffer.from(CSV, 'utf8')))
      expect(await utf8.importer.detectEncoding()).toEqual({ encoding: 'utf-8', guessed: false })

      const le = makeImporter(writeFile('utf16le.csv', UTF16LE_BOM, Buffer.from(CSV, 'utf16le')))
      expect(await le.importer.detectEncoding()).toEqual({ encoding: 'utf-16le', guessed: false })

      const be = makeImporter(writeFile('utf16be.csv', UTF16BE_BOM, utf16be(CSV)))
      expect(await be.importer.detectEncoding()).toEqual({ encoding: 'utf-16be', guessed: false })
    })

    it('flags Windows-1252 as a guess when the file is not valid UTF-8', async () => {
      const { importer } = makeImporter(writeFile('cp1252.csv', Buffer.from(CSV, 'latin1')))
      expect(await importer.detectEncoding()).toEqual({ encoding: 'windows-1252', guessed: true })
    })

    it('finds invalid UTF-8 that only appears late in a large file', async () => {
      const filler = Buffer.from('1,Malaga\n'.repeat(50_000), 'ascii')
      const file = writeFile('late.csv', Buffer.from('id,city\n', 'ascii'), filler, Buffer.from('2,Zürich\n', 'latin1'))
      const { importer } = makeImporter(file)
      expect(await importer.detectEncoding()).toEqual({ encoding: 'windows-1252', guessed: true })

      const { imported } = await runImport(file)
      expect(imported).toHaveLength(50_001)
      expect(imported[imported.length - 1]).toEqual({ id: '2', city: 'Zürich' })
    })

    it('detects an empty file as UTF-8', async () => {
      const { importer } = makeImporter(writeFile('empty.csv'))
      expect(await importer.detectEncoding()).toEqual({ encoding: 'utf-8', guessed: false })
    })
  })

  describe('multi-byte characters across read chunks', () => {
    // fs read streams hand out 64 KiB chunks. With an 8 byte header and 6 byte
    // rows, the 3 byte "€" of one row is split by the chunk boundary at 196608.
    it('keeps characters that straddle a chunk boundary intact', async () => {
      const rowCount = 40_000
      const rows = Array.from({ length: rowCount }, () => '1,€\n').join('')
      const file = writeFile('boundaries.csv', Buffer.from('id,city\n' + rows, 'utf8'))

      const { imported } = await runImport(file)

      expect(imported).toHaveLength(rowCount)
      expect(imported.filter((row) => row.city !== '€')).toEqual([])
    })
  })

  describe('explicit encoding', () => {
    it('decodes the file with the selected encoding', async () => {
      // "Привет" in Windows-1251. Not valid UTF-8, so auto detection would
      // guess Windows-1252.
      const privet = Buffer.from([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2])
      const file = writeFile('cp1251.csv', Buffer.from('id,city\n1,', 'ascii'), privet, Buffer.from('\n', 'ascii'))

      const { imported } = await runImport(file, 'windows-1251')

      expect(imported).toEqual([{ id: '1', city: 'Привет' }])
    })

    it('decodes UTF-16 without a byte order mark when selected', async () => {
      const file = writeFile('utf16le-no-bom.csv', Buffer.from(CSV, 'utf16le'))
      const { imported } = await runImport(file, 'utf-16le')
      expect(imported).toEqual(EXPECTED_ROWS)
    })

    it('writes nothing when the file is not valid in the selected encoding', async () => {
      const filler = Buffer.from('1,Malaga\n'.repeat(50_000), 'ascii')
      const file = writeFile('late.csv', Buffer.from('id,city\n', 'ascii'), filler, Buffer.from('2,Zürich\n', 'latin1'))
      const { importer, imported } = makeImporter(file, 'utf-8')

      await expect(
        importer.read(importer.getImporterOptions({ isPreview: false }), { connection: {} })
      ).rejects.toThrow(/not valid UTF-8/)
      expect(imported).toEqual([])
    })

    it('fails the preview when its rows are not valid in the selected encoding', async () => {
      const file = writeFile('cp1252.csv', Buffer.from(CSV, 'latin1'))
      const { importer } = makeImporter(file, 'utf-8')
      await expect(importer.getPreview()).rejects.toThrow(/not valid UTF-8/)
    })
  })

  describe('preview', () => {
    it('decodes the preview rows', async () => {
      const file = writeFile('cp1252.csv', Buffer.from(CSV, 'latin1'))
      const { importer } = makeImporter(file)
      const preview: any = await importer.getPreview()
      expect(preview.data).toEqual(EXPECTED_ROWS)
    })

    it('stops reading the file once the preview rows are parsed', async () => {
      const rows = '1,Malaga\n'.repeat(500_000)
      const file = writeFile('large.csv', Buffer.from('id,city\n' + rows, 'ascii'))
      const { importer } = makeImporter(file, 'utf-8')

      const createReadStream = vi.spyOn(fs, 'createReadStream')
      try {
        const preview: any = await importer.getPreview()
        expect(preview.data).toHaveLength(10)

        expect(createReadStream).toHaveBeenCalledTimes(1)
        const stream: fs.ReadStream = createReadStream.mock.results[0].value
        if (!stream.closed) await new Promise<void>((resolve) => stream.once('close', () => resolve()))
        expect(stream.bytesRead).toBeLessThan(fs.statSync(file).size)
      } finally {
        createReadStream.mockRestore()
      }
    })
  })
})
