import { describe, it, expect } from "vitest";
import { getImporterClass } from '@commercial/backend/lib/import/utils'
import CsvImporter from '@commercial/backend/lib/import/formats/csv'
import JsonImporter from '@commercial/backend/lib/import/formats/json'
import JsonLineImporter from '@commercial/backend/lib/import/formats/jsonline'
import XlsxImporter from '@commercial/backend/lib/import/formats/xlsx'

describe('getImporterClass', () => {
  it.each([
    ['csv', CsvImporter],
    ['xlsx', XlsxImporter],
    ['json', JsonImporter],
    ['jsonl', JsonLineImporter],
  ])('reads a %s file with its importer', (fileType, Importer) => {
    const importer = getImporterClass({ fileType, fileName: `/tmp/data.${fileType}` }, {})

    expect(importer.constructor).toBe(Importer)
    expect(importer.fileName).toBe(`/tmp/data.${fileType}`)
  })

  // The last is a property of every object, which a lookup by name finds
  it.each(['txt', '', undefined, 'constructor'])('refuses a file of type %s', (fileType) => {
    expect(() => getImporterClass({ fileType, fileName: '/tmp/data' }, {}))
      .toThrow('File type not supported. Supported types: .csv, .xlsx, .json, .jsonl')
  })
})
