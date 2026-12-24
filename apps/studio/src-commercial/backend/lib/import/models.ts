import { TableOrView } from "@/lib/db/models"

export interface ImportMap {
  fileColumn: string
  tableColumn: string
}

export interface ImportOptions {
  fileName: string
  columnDelimeter: string | null
  quoteCharacter: string | null
  escapeCharacter: string | null
  newlineCharacter: string | null
  nullableValues: string[]
  trimWhitespaces: boolean 
  truncateTable: boolean
  runAsUpsert: boolean
  useHeaders: boolean
  fileType: string
  /** A TextDecoder label for text files. Detected from the file when null. */
  encoding: string | null
  /** Imports bytes that are not valid in the encoding as U+FFFD instead of refusing the file */
  replaceInvalidCharacters: boolean
  table: TableOrView
  importMap: ImportMap[] | null
  sheet: string | null
}
