import { describe, it, expect, vi, afterEach } from "vitest";
import XLSX from 'xlsx'
import XlsxImporter from '@commercial/backend/lib/import/formats/xlsx'

describe('XlsxImporter error handling', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('reports a file that does not fit in memory as too large', async () => {
    vi.spyOn(XLSX, 'readFile').mockImplementation(() => {
      throw new RangeError('Array buffer allocation failed')
    })
    const importer = new XlsxImporter('/fake/large.xlsx', {}, {} as any, null)

    await expect(importer.getSheets()).rejects.toThrow(
      'The file is too large to read into memory (Array buffer allocation failed)'
    )
  })
})
