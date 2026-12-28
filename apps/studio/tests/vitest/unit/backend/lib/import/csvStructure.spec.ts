import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from 'fs'
import os from 'os'
import path from 'path'
import CsvImporter from '@commercial/backend/lib/import/formats/csv'

describe('CsvImporter file structure', () => {
  let dir: string

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bks-csv-structure-'))
  })

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true })
  })

  function writeFile(name: string, content: string | Buffer): string {
    const file = path.join(dir, name)
    fs.writeFileSync(file, content)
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
        const result = await readStream(importerOptions, { connection: {} }, storeValues.fileName)
        if (result.aborted) throw new Error(`Import aborted: ${result.error}`)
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

  // Enough rows that the file is read in several chunks
  function manyRows(count: number, row: (index: number) => string): string {
    return Array.from({ length: count }, (_, index) => row(index + 1)).join('\n')
  }

  describe('a file with a malformed row', () => {
    it.each([
      ['too few fields', 'id,city\n1,Lima\n2\n3,Oslo\n', /Too few fields/],
      ['too many fields', 'id,city\n1,Lima\n2,Bern,Switzerland\n3,Oslo\n', /Too many fields/],
      ['an unclosed quote', 'id,city\n1,Lima\n2,"Bern\n3,Oslo\n', /Quoted field unterminated/],
    ])('is refused for %s before the client begins', async (_name, csv, message) => {
      const { importer, imported, connection } = makeImporter(writeFile('malformed.csv', csv))

      await expect(importer.importFile()).rejects.toThrow(message)

      expect(connection.importFile).not.toHaveBeenCalled()
      expect(imported).toEqual([])
    })

    it('is refused when the row is far into the file', async () => {
      const csv = `id,city\n${manyRows(30000, (id) => `${id},City ${id}`)}\n30001\n`
      const { importer, imported, connection } = makeImporter(writeFile('late.csv', csv))

      await expect(importer.importFile()).rejects.toThrow(/Import aborted: Too few fields/)

      expect(connection.importFile).not.toHaveBeenCalled()
      expect(imported).toEqual([])
    })

    it('is refused when invalid characters are replaced, which leaves a row short', async () => {
      // A UTF-16 file cut off in the middle of a character
      const file = writeFile('cut.csv', Buffer.concat([Buffer.from('id,city\n1,Lima\n', 'utf16le'), Buffer.from([0x32])]))
      const { importer, imported, connection } = makeImporter(file, { encoding: 'utf-16le', replaceInvalidCharacters: true })

      await expect(importer.importFile()).rejects.toThrow(/Too few fields/)

      expect(connection.importFile).not.toHaveBeenCalled()
      expect(imported).toEqual([])
    })

    it('writes none of the rows read with it, for a file that changes once it is checked', async () => {
      const { importer, imported } = makeImporter(writeFile('malformed.csv', 'id,city\n1,Lima\n2\n3,Oslo\n'))

      const result = await importer.read(importer.getImporterOptions({ isPreview: false }), { connection: {} })

      expect(result.aborted).toBe(true)
      expect(result.error).toMatch(/Too few fields/)
      expect(imported).toEqual([])
    })

    it('still shows in the preview', async () => {
      const { importer } = makeImporter(writeFile('malformed.csv', 'id,city\n1,Lima\n2\n3,Oslo\n'))

      const preview: any = await importer.getPreview()

      expect(preview.data).toEqual([{ id: '1', city: 'Lima' }, { id: '2' }, { id: '3', city: 'Oslo' }])
    })
  })

  describe('a file with one column', () => {
    // No separator is set when separators are detected
    const detected = { columnDelimeter: null, importMap: [{ fileColumn: 'city', tableColumn: 'city' }] }

    it('is imported when separators are detected', async () => {
      const { importer, imported } = makeImporter(writeFile('single.csv', 'city\nLima\nBern\nOslo\n'), detected)

      await importer.importFile()

      expect(imported).toEqual([{ city: 'Lima' }, { city: 'Bern' }, { city: 'Oslo' }])
    })

    it('is imported in full when it is read in several chunks', async () => {
      const csv = `city\n${manyRows(30000, (id) => `City ${id}`)}\n`
      const { importer, imported } = makeImporter(writeFile('single.csv', csv), detected)

      await importer.importFile()

      expect(imported).toHaveLength(30000)
      expect(imported[29999]).toEqual({ city: 'City 30000' })
    })

    it('is imported with a separator set', async () => {
      const { importer, imported } = makeImporter(writeFile('single.csv', 'city\nLima\nBern\n'), { ...detected, columnDelimeter: ',' })

      await importer.importFile()

      expect(imported).toEqual([{ city: 'Lima' }, { city: 'Bern' }])
    })

    it('is refused when a row holds the separator the file is then read with', async () => {
      const file = writeFile('single.csv', 'city\nLima\nBern, Switzerland\n')
      const { importer, imported, connection } = makeImporter(file, detected)

      await expect(importer.importFile()).rejects.toThrow(/Too many fields/)

      expect(connection.importFile).not.toHaveBeenCalled()
      expect(imported).toEqual([])
    })
  })

  describe('a file with several columns', () => {
    it('is imported with the separator that is detected', async () => {
      const file = writeFile('semicolons.csv', 'id;city\n1;Lima\n2;Bern\n')
      const { importer, imported } = makeImporter(file, { columnDelimeter: null })

      await importer.importFile()

      expect(imported).toEqual([{ id: '1', city: 'Lima' }, { id: '2', city: 'Bern' }])
    })
  })
})
