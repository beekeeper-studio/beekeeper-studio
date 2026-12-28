import JSONImporter from "./formats/json"
import JSONLineImporter from "./formats/jsonline"
import CSVImporter from "./formats/csv"
import XLSXImporter from "./formats/xlsx"

export function getImporterClass (importOptions, connection, table) {
  const ImporterClass = {
    csv: CSVImporter,
    xlsx: XLSXImporter,
    json: JSONImporter,
    jsonl: JSONLineImporter
  }

  if (!Object.hasOwn(ImporterClass, importOptions.fileType)) {
    const supported = Object.keys(ImporterClass).map((fileType) => `.${fileType}`).join(', ')
    throw new Error(`File type not supported. Supported types: ${supported}`)
  }

  return new ImporterClass[importOptions.fileType](importOptions.fileName, importOptions, connection, importOptions.table)
}
