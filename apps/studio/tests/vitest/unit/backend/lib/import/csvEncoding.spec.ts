import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from 'fs'
import os from 'os'
import path from 'path'
import Papa from 'papaparse'
import CsvImporter from '@commercial/backend/lib/import/formats/csv'
import { createDecodedStream } from '@commercial/backend/lib/import/fileEncoding'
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

// The same numbers on every run, so that a failure can be run again
function randomNumbers(seed: number): () => number {
  let state = seed
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 0x100000000
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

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

  function makeImporter(file: string, options: Record<string, any> = {}) {
    const imported: Record<string, any>[] = []
    const connection = {
      connectionType: 'sqlite',
      getImportSQL: async (importData: { data: Record<string, any>[] }[]) => {
        importData.forEach(({ data }) => imported.push(...data))
        return 'sql'
      },
      importLineReadCommand: async () => null,
      // What a database client does once it has begun, and created or emptied the table
      importFile: vi.fn(async (_table, { importerOptions, storeValues }, readStream) => {
        await readStream(importerOptions, { connection: {} }, storeValues.fileName)
      }),
    } as any
    const importer = new CsvImporter(file, {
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
      encoding: null,
      replaceInvalidCharacters: false,
      ...options,
    }, connection, { name: 'cities', schema: null } as any)
    importer.importScriptOptions = {
      storeValues: { runAsUpsert: false },
      executeOptions: { multiple: true },
    }
    return { importer, imported, connection }
  }

  async function runImport(file: string, options: Record<string, any> = {}) {
    const { importer, imported } = makeImporter(file, options)
    await importer.importFile()
    return { imported }
  }

  async function detect(file: string) {
    return await makeImporter(file).importer.detectEncoding()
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

    it('imports UTF-16 files that have no byte order mark', async () => {
      const le = writeFile('utf16le-no-bom.csv', Buffer.from(CSV, 'utf16le'))
      expect(await detect(le)).toEqual({ encoding: 'utf-16le', guessed: true })
      expect((await runImport(le)).imported).toEqual(EXPECTED_ROWS)

      const be = writeFile('utf16be-no-bom.csv', utf16be(CSV))
      expect(await detect(be)).toEqual({ encoding: 'utf-16be', guessed: true })
      expect((await runImport(be)).imported).toEqual(EXPECTED_ROWS)
    })

    it('imports a Windows-1252 file without replacement characters', async () => {
      const file = writeFile('cp1252.csv', Buffer.from(CSV, 'latin1'))
      const { imported } = await runImport(file)
      expect(imported).toEqual(EXPECTED_ROWS)
    })

    it('reports UTF-8 for plain ASCII and valid UTF-8 files', async () => {
      const ascii = writeFile('ascii.csv', Buffer.from('id,city\n1,Malaga\n', 'ascii'))
      expect(await detect(ascii)).toEqual({ encoding: 'utf-8', guessed: false })

      const utf8 = writeFile('utf8.csv', Buffer.from(CSV, 'utf8'))
      expect(await detect(utf8)).toEqual({ encoding: 'utf-8', guessed: false })
    })

    it('reports the encoding named by a byte order mark', async () => {
      const utf8 = writeFile('utf8-bom.csv', UTF8_BOM, Buffer.from(CSV, 'utf8'))
      expect(await detect(utf8)).toEqual({ encoding: 'utf-8', guessed: false })

      const le = writeFile('utf16le.csv', UTF16LE_BOM, Buffer.from(CSV, 'utf16le'))
      expect(await detect(le)).toEqual({ encoding: 'utf-16le', guessed: false })

      const be = writeFile('utf16be.csv', UTF16BE_BOM, utf16be(CSV))
      expect(await detect(be)).toEqual({ encoding: 'utf-16be', guessed: false })
    })

    it('flags Windows-1252 as a guess when the file is not valid UTF-8', async () => {
      const file = writeFile('cp1252.csv', Buffer.from(CSV, 'latin1'))
      expect(await detect(file)).toEqual({ encoding: 'windows-1252', guessed: true })
    })

    it('keeps UTF-8, as a guess, for a UTF-8 file with a few bytes that are not', async () => {
      const file = writeFile('damaged.csv', Buffer.from(CSV, 'utf8'), Buffer.from('3,Besan\xe7on\n', 'latin1'))
      expect(await detect(file)).toEqual({ encoding: 'utf-8', guessed: true })
    })

    it('keeps UTF-8 for a damaged file whose other text is replacement characters from an earlier conversion', async () => {
      const rows = Array.from({ length: 200 }, (_, id) => `${id},Besan\ufffdon\n`).join('')
      const file = writeFile('twice-damaged.csv', Buffer.from('id,city\n' + rows, 'utf8'), Buffer.from('200,Besan\xe7on\n', 'latin1'))
      expect(await detect(file)).toEqual({ encoding: 'utf-8', guessed: true })
    })

    it('keeps UTF-8 when the bad bytes are as many as the characters that are valid', async () => {
      const file = writeFile('even.csv', Buffer.from('id,city\n1,Málaga\n', 'utf8'), Buffer.from('2,Besan\xe7on\n', 'latin1'))
      expect(await detect(file)).toEqual({ encoding: 'utf-8', guessed: true })
    })

    it('does not take stray or padding zero bytes for UTF-16, but is not certain of UTF-8 either', async () => {
      const stray = writeFile('stray.csv', Buffer.from('id,city\n1,Mal\0aga\n2,Zürich\n', 'utf8'))
      expect(await detect(stray)).toEqual({ encoding: 'utf-8', guessed: true })

      const padded = writeFile('padded.csv', Buffer.from('id,city\n1,Málaga\n', 'utf8'), Buffer.alloc(64))
      expect(await detect(padded)).toEqual({ encoding: 'utf-8', guessed: true })
    })

    it('guesses UTF-16 for Chinese text, where common characters have their zero byte on the other side', async () => {
      // 一, 开 and 怀 are U+4E00, U+5F00 and U+6000
      const csv = 'id,city\n1,"北京市朝阳区建国门外大街一号"\n2,"上海浦东新区开发区怀柔路"\n'
      expect(await detect(writeFile('zh-le.csv', Buffer.from(csv, 'utf16le')))).toEqual({ encoding: 'utf-16le', guessed: true })
      expect(await detect(writeFile('zh-be.csv', utf16be(csv)))).toEqual({ encoding: 'utf-16be', guessed: true })
    })

    it('refuses UTF-32, whose little endian mark begins with the UTF-16 one', async () => {
      const text = 'id,city\n1,Malaga\n'
      const le = Buffer.alloc(text.length * 4)
      const be = Buffer.alloc(text.length * 4)
      for (let index = 0; index < text.length; index++) {
        le.writeUInt32LE(text.charCodeAt(index), index * 4)
        be.writeUInt32BE(text.charCodeAt(index), index * 4)
      }
      const files = [
        writeFile('utf32le.csv', Buffer.from([0xff, 0xfe, 0x00, 0x00]), le),
        writeFile('utf32be.csv', Buffer.from([0x00, 0x00, 0xfe, 0xff]), be),
      ]
      for (const file of files) {
        const { importer, connection } = makeImporter(file)
        await expect(importer.detectEncoding()).rejects.toThrow(/UTF-32 files are not supported/)
        await expect(importer.getPreview()).rejects.toThrow(/UTF-32 files are not supported/)
        await expect(importer.importFile()).rejects.toThrow(/UTF-32 files are not supported/)
        expect(connection.importFile).not.toHaveBeenCalled()
      }
    })

    it('takes East Asian encodings for a guess, and decodes them when chosen', async () => {
      // "東京" and "大阪" in each encoding
      const cities: Record<string, number[]> = {
        'shift_jis': [0x93, 0x8c, 0x8b, 0x9e, 0x0a, 0x32, 0x2c, 0x91, 0xe5, 0x8d, 0xe3, 0x0a],
        'euc-jp': [0xc5, 0xec, 0xb5, 0xfe, 0x0a, 0x32, 0x2c, 0xc2, 0xe7, 0xba, 0xe5, 0x0a],
        'big5': [0xaa, 0x46, 0xa8, 0xca, 0x0a, 0x32, 0x2c, 0xa4, 0x6a, 0xa8, 0xc1, 0x0a],
        'gbk': [0x96, 0x7c, 0xbe, 0xa9, 0x0a, 0x32, 0x2c, 0xb4, 0xf3, 0xda, 0xe6, 0x0a],
      }
      for (const [encoding, bytes] of Object.entries(cities)) {
        const file = writeFile(`${encoding}.csv`, Buffer.from('id,city\n1,', 'ascii'), Buffer.from(bytes))
        expect(await detect(file), encoding).toEqual({ encoding: 'windows-1252', guessed: true })
        const { imported } = await runImport(file, { encoding })
        expect(imported, encoding).toEqual([{ id: '1', city: '東京' }, { id: '2', city: '大阪' }])
      }
    })

    it('guesses UTF-16 for text that is mostly outside ASCII', async () => {
      const csv = 'id,city\n1,Москва и Санкт-Петербург\n2,Ελλάδα και Κύπρος\n'
      const file = writeFile('utf16le-cyrillic.csv', Buffer.from(csv, 'utf16le'))
      expect(await detect(file)).toEqual({ encoding: 'utf-16le', guessed: true })
    })

    it('finds invalid UTF-8 that only appears late in a large file', async () => {
      const filler = Buffer.from('1,Malaga\n'.repeat(50_000), 'ascii')
      const file = writeFile('late.csv', Buffer.from('id,city\n', 'ascii'), filler, Buffer.from('2,Zürich\n', 'latin1'))
      expect(await detect(file)).toEqual({ encoding: 'windows-1252', guessed: true })

      const { imported } = await runImport(file)
      expect(imported).toHaveLength(50_001)
      expect(imported[imported.length - 1]).toEqual({ id: '2', city: 'Zürich' })
    })

    it('detects an empty file as UTF-8', async () => {
      expect(await detect(writeFile('empty.csv'))).toEqual({ encoding: 'utf-8', guessed: false })
    })

    it('detects again when the file is saved in another encoding before the import', async () => {
      const file = writeFile('cities.csv', Buffer.from(CSV, 'latin1'))
      const { importer, imported } = makeImporter(file)
      expect(((await importer.getPreview()) as any).data).toEqual(EXPECTED_ROWS)

      fs.writeFileSync(file, Buffer.from(CSV, 'utf8'))
      await importer.importFile()

      expect(imported).toEqual(EXPECTED_ROWS)
    })
  })

  describe('multi-byte characters across read chunks', () => {
    // Rows of 7 bytes drift against the power of two sized chunks a read
    // stream hands out, so over 8 chunks a boundary falls at every offset of
    // a row, the two inside its 3 byte "€" included.
    it('keeps characters that straddle a chunk boundary intact', async () => {
      const row = '12,€\n'
      const chunkSize = fs.createReadStream(__filename).readableHighWaterMark
      const rowCount = Math.ceil((8 * chunkSize) / Buffer.byteLength(row))
      const file = writeFile('boundaries.csv', Buffer.from('id,city\n' + row.repeat(rowCount), 'utf8'))

      const { imported } = await runImport(file)

      expect(imported).toHaveLength(rowCount)
      expect(imported.filter(({ city }) => city !== '€')).toEqual([])
    })
  })

  describe('decoding in chunks', () => {
    async function readAll(file: string, encoding: string, replaceInvalid = false): Promise<string> {
      let text = ''
      for await (const part of createDecodedStream(file, encoding, { replaceInvalid })) text += part
      return text
    }

    // Random bytes put every kind of sequence across a chunk boundary, valid or not
    it.each(ImportEncodings.map(({ value }) => value))('%s: agrees with decoding the whole file at once', async (encoding) => {
      const random = randomNumbers(encoding.length * 7919 + 13)
      const bytes = Buffer.alloc(200_000 + Math.floor(random() * 100_000))
      for (let index = 0; index < bytes.length; index++) bytes[index] = Math.floor(random() * 256)
      const file = writeFile('random.csv', bytes)

      expect(await readAll(file, encoding, true)).toBe(new TextDecoder(encoding).decode(bytes))

      let whole: string | null = null
      try {
        whole = new TextDecoder(encoding, { fatal: true }).decode(bytes)
      } catch {
        // Left null: the bytes are not valid in the encoding
      }
      if (whole === null) await expect(readAll(file, encoding)).rejects.toThrow(/is not valid/)
      else expect(await readAll(file, encoding)).toBe(whole)
    })

    const random = randomNumbers(7)
    const pieces = ['Málaga', '東京', '😀', 'a,b', 'say "hi"', 'line\nbreak', 'crlf\r\nbreak', ' pad ', '\ufffd', '0']
    const rows = Array.from({ length: 20_000 }, (_, id) => ({
      id: String(id),
      city: Array.from({ length: 1 + Math.floor(random() * 3) }, () => pieces[Math.floor(random() * pieces.length)]).join(''),
    }))
    const csv = Papa.unparse(rows, { newline: '\n' }) + '\n'

    it.each([
      ['UTF-8', Buffer.from(csv, 'utf8')],
      ['UTF-8 with a byte order mark', Buffer.concat([UTF8_BOM, Buffer.from(csv, 'utf8')])],
      ['UTF-16 LE with a byte order mark', Buffer.concat([UTF16LE_BOM, Buffer.from(csv, 'utf16le')])],
      ['UTF-16 BE with a byte order mark', Buffer.concat([UTF16BE_BOM, utf16be(csv)])],
      ['UTF-16 LE without a byte order mark', Buffer.from(csv, 'utf16le')],
      ['UTF-16 BE without a byte order mark', utf16be(csv)],
    ])('%s: imports quoted fields, line breaks and characters outside the BMP as written', async (_name, bytes) => {
      const { imported } = await runImport(writeFile('generated.csv', bytes))
      expect(imported).toHaveLength(rows.length)
      expect(imported.filter((row, index) => row.id !== rows[index].id || row.city !== rows[index].city)).toEqual([])
    })
  })

  describe('separators with other encodings', () => {
    it('finds semicolons in Windows-1252, with headers outside ASCII', async () => {
      const file = writeFile('semicolons.csv', Buffer.from('número;città\r\n1;Málaga\r\n2;Zürich\r\n', 'latin1'))
      const { imported } = await runImport(file, {
        columnDelimeter: '',
        importMap: [{ fileColumn: 'número', tableColumn: 'id' }, { fileColumn: 'città', tableColumn: 'city' }],
      })
      expect(imported).toEqual(EXPECTED_ROWS)
    })

    it('finds tabs in UTF-16 LE, as Excel writes "Unicode Text"', async () => {
      const file = writeFile('unicode-text.csv', UTF16LE_BOM, Buffer.from(CSV.replace(/,/g, '\t').replace(/\n/g, '\r\n'), 'utf16le'))
      const { imported } = await runImport(file, { columnDelimeter: '' })
      expect(imported).toEqual(EXPECTED_ROWS)
    })
  })

  describe('explicit encoding', () => {
    it('decodes the file with the selected encoding', async () => {
      // "Привет" in Windows-1251. Not valid UTF-8, so auto detection would
      // guess Windows-1252.
      const privet = Buffer.from([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2])
      const file = writeFile('cp1251.csv', Buffer.from('id,city\n1,', 'ascii'), privet, Buffer.from('\n', 'ascii'))

      const { imported } = await runImport(file, { encoding: 'windows-1251' })

      expect(imported).toEqual([{ id: '1', city: 'Привет' }])
    })

    it('refuses an encoding the decoder does not know before the database client begins', async () => {
      const { importer, connection } = makeImporter(writeFile('utf8.csv', Buffer.from(CSV, 'utf8')), { encoding: 'no-such-encoding' })
      await expect(importer.getPreview()).rejects.toThrow(/no-such-encoding/)
      await expect(importer.importFile()).rejects.toThrow(/no-such-encoding/)
      expect(connection.importFile).not.toHaveBeenCalled()
    })

    it('fails the preview when its rows are not valid in the selected encoding', async () => {
      const file = writeFile('cp1252.csv', Buffer.from(CSV, 'latin1'))
      const { importer } = makeImporter(file, { encoding: 'utf-8' })
      await expect(importer.getPreview()).rejects.toThrow(/not valid UTF-8/)
    })
  })

  describe('a file that is not valid in its encoding', () => {
    // One byte of Windows-1252, after more than a read chunk of valid rows
    function writeDamagedFile(): string {
      const filler = Buffer.from('1,Malaga\n'.repeat(50_000), 'ascii')
      return writeFile('damaged.csv', Buffer.from(CSV, 'utf8'), filler, Buffer.from('3,Besan\xe7on\n', 'latin1'))
    }

    it('is refused before the database client begins', async () => {
      const { importer, imported, connection } = makeImporter(writeDamagedFile(), { encoding: 'utf-8' })

      await expect(importer.importFile()).rejects.toThrow(/not valid UTF-8/)

      expect(connection.importFile).not.toHaveBeenCalled()
      expect(imported).toEqual([])
    })

    it('is refused when UTF-8 is only the guess of auto detection', async () => {
      const { importer, connection } = makeImporter(writeDamagedFile())

      await expect(importer.importFile()).rejects.toThrow(/not valid UTF-8/)

      expect(connection.importFile).not.toHaveBeenCalled()
    })

    it('fails the read if the file stops being valid once the import has begun', async () => {
      const { importer } = makeImporter(writeDamagedFile(), { encoding: 'utf-8' })

      await expect(
        importer.read(importer.getImporterOptions({ isPreview: false }), { connection: {} })
      ).rejects.toThrow(/not valid UTF-8/)
    })

    it('writes no more rows once the read has failed part way', async () => {
      const { importer, imported, connection } = makeImporter(writeDamagedFile(), { encoding: 'utf-8' })
      // Slow enough that the read fails while the first rows are being written
      connection.importLineReadCommand = async () => { await sleep(20) }

      await expect(
        importer.read(importer.getImporterOptions({ isPreview: false }), { connection: {} })
      ).rejects.toThrow(/not valid UTF-8/)
      const written = imported.length
      await sleep(150)

      expect(written).toBeLessThan(50_000)
      expect(imported).toHaveLength(written)
    })

    it('is imported by the same importer once the file is fixed', async () => {
      const file = writeDamagedFile()
      const { importer, imported } = makeImporter(file)
      await expect(importer.importFile()).rejects.toThrow(/not valid UTF-8/)

      fs.writeFileSync(file, Buffer.from(CSV, 'latin1'))
      await importer.importFile()

      expect(imported).toEqual(EXPECTED_ROWS)
    })

    it('is imported with replacement characters when asked for', async () => {
      const { imported } = await runImport(writeDamagedFile(), { replaceInvalidCharacters: true })

      expect(imported).toHaveLength(50_003)
      expect(imported.slice(0, 2)).toEqual(EXPECTED_ROWS)
      expect(imported[imported.length - 1]).toEqual({ id: '3', city: 'Besan\ufffdon' })
      expect(imported.filter(({ city }) => city.includes('\ufffd'))).toHaveLength(1)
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
      // With the encoding given, the file is only opened to be parsed
      const { importer } = makeImporter(file, { encoding: 'utf-8' })

      const createReadStream = vi.spyOn(fs, 'createReadStream')
      try {
        const preview: any = await importer.getPreview()
        expect(preview.data).toHaveLength(10)

        const stream: fs.ReadStream = createReadStream.mock.results.at(-1).value
        if (!stream.closed) await new Promise<void>((resolve) => stream.once('close', () => resolve()))
        expect(stream.bytesRead).toBeLessThan(fs.statSync(file).size)
      } finally {
        createReadStream.mockRestore()
      }
    })
  })
})
