export interface ImportEncoding {
  /** Label that TextDecoder accepts */
  value: string
  name: string
  /** Script or region the encoding covers, shown next to the name */
  script?: string
}

export interface DetectedEncoding {
  /** Label that TextDecoder accepts */
  encoding: string
  /** True when the file's bytes do not establish the encoding, so it is an assumption */
  guessed: boolean
}

/** Encodings a text file can be imported in, in the order the import form lists them */
export const ImportEncodings: ImportEncoding[] = [
  { value: 'utf-8', name: 'UTF-8' },
  { value: 'utf-16le', name: 'UTF-16 LE' },
  { value: 'utf-16be', name: 'UTF-16 BE' },
  { value: 'windows-1252', name: 'Windows-1252', script: 'Western European' },
  { value: 'iso-8859-1', name: 'ISO-8859-1', script: 'Western European' },
  { value: 'iso-8859-15', name: 'ISO-8859-15', script: 'Western European' },
  { value: 'macintosh', name: 'Mac Roman', script: 'Western European' },
  { value: 'windows-1250', name: 'Windows-1250', script: 'Central European' },
  { value: 'iso-8859-2', name: 'ISO-8859-2', script: 'Central European' },
  { value: 'windows-1251', name: 'Windows-1251', script: 'Cyrillic' },
  { value: 'koi8-r', name: 'KOI8-R', script: 'Cyrillic' },
  { value: 'windows-1253', name: 'Windows-1253', script: 'Greek' },
  { value: 'windows-1254', name: 'Windows-1254', script: 'Turkish' },
  { value: 'windows-1255', name: 'Windows-1255', script: 'Hebrew' },
  { value: 'windows-1256', name: 'Windows-1256', script: 'Arabic' },
  { value: 'windows-1257', name: 'Windows-1257', script: 'Baltic' },
  { value: 'windows-1258', name: 'Windows-1258', script: 'Vietnamese' },
  { value: 'windows-874', name: 'Windows-874', script: 'Thai' },
  { value: 'shift_jis', name: 'Shift JIS', script: 'Japanese' },
  { value: 'euc-jp', name: 'EUC-JP', script: 'Japanese' },
  { value: 'gbk', name: 'GBK', script: 'Simplified Chinese' },
  { value: 'gb18030', name: 'GB18030', script: 'Simplified Chinese' },
  { value: 'big5', name: 'Big5', script: 'Traditional Chinese' },
  { value: 'euc-kr', name: 'EUC-KR', script: 'Korean' },
]

/** Display name of an encoding, or the label itself when it is not one of ImportEncodings */
export function encodingName(encoding: string): string {
  return ImportEncodings.find(({ value }) => value === encoding)?.name ?? encoding
}

/** The name with what the encoding covers, as a list of encodings shows it */
export function encodingLabel({ name, script }: ImportEncoding): string {
  return script ? `${name} (${script})` : name
}
