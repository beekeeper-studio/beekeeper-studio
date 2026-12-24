import fs from 'fs'
import { Readable } from 'stream'
import { DetectedEncoding, encodingName } from '@/lib/import/encodings'

// What Excel on Windows writes for a plain "CSV" in most locales, which makes
// it the likeliest encoding of a file that is not Unicode.
const FALLBACK_ENCODING = 'windows-1252'

const BYTE_ORDER_MARKS = [
  { encoding: 'utf-8', bytes: Buffer.from([0xef, 0xbb, 0xbf]) },
  { encoding: 'utf-16le', bytes: Buffer.from([0xff, 0xfe]) },
  { encoding: 'utf-16be', bytes: Buffer.from([0xfe, 0xff]) },
]
const LONGEST_BYTE_ORDER_MARK = Math.max(...BYTE_ORDER_MARKS.map(({ bytes }) => bytes.length))

export class InvalidEncodingError extends Error {
  constructor(encoding: string) {
    super(`The file is not valid ${encodingName(encoding)}. Choose a different File Encoding in the Choose File step.`)
    this.name = 'InvalidEncodingError'
  }
}

/**
 * Yields the text of a file, decoded chunk by chunk so that a character split
 * across two reads stays whole. A leading byte order mark is dropped.
 * @throws {InvalidEncodingError} at the first bytes that are not valid in `encoding`
 */
async function* decodeFile(fileName: string, encoding: string): AsyncGenerator<string> {
  const decoder = new TextDecoder(encoding, { fatal: true })
  try {
    for await (const chunk of fs.createReadStream(fileName)) {
      const text = decoder.decode(chunk, { stream: true })
      if (text) yield text
    }
    const rest = decoder.decode()
    if (rest) yield rest
  } catch (err) {
    if (err?.code === 'ERR_ENCODING_INVALID_ENCODED_DATA') throw new InvalidEncodingError(encoding)
    throw err
  }
}

/** A stream of the file's text. It fails with an InvalidEncodingError where the file is not valid in `encoding`. */
export function createDecodedStream(fileName: string, encoding: string): Readable {
  return Readable.from(decodeFile(fileName, encoding))
}

/** @throws {InvalidEncodingError} unless the whole file is valid in `encoding` */
export async function validateFileEncoding(fileName: string, encoding: string): Promise<void> {
  for await (const _text of decodeFile(fileName, encoding)) {
    // Decoding the file to its end is the check
  }
}

async function readByteOrderMark(fileName: string): Promise<string | null> {
  const file = await fs.promises.open(fileName, 'r')
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(LONGEST_BYTE_ORDER_MARK), 0, LONGEST_BYTE_ORDER_MARK, 0)
    const start = buffer.subarray(0, bytesRead)
    const mark = BYTE_ORDER_MARKS.find(({ bytes }) => start.subarray(0, bytes.length).equals(bytes))
    return mark?.encoding ?? null
  } finally {
    await file.close()
  }
}

/**
 * A byte order mark names the encoding. Without one, a file that reads as
 * UTF-8 from start to end is UTF-8, and anything else can only be guessed.
 */
export async function detectFileEncoding(fileName: string): Promise<DetectedEncoding> {
  const marked = await readByteOrderMark(fileName)
  if (marked) return { encoding: marked, guessed: false }

  try {
    await validateFileEncoding(fileName, 'utf-8')
    return { encoding: 'utf-8', guessed: false }
  } catch (err) {
    if (!(err instanceof InvalidEncodingError)) throw err
    return { encoding: FALLBACK_ENCODING, guessed: true }
  }
}
