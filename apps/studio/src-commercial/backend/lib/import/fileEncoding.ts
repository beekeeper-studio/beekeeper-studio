import fs from 'fs'
import { Readable } from 'stream'
import { DetectedEncoding, encodingName } from '@/lib/import/encodings'

// What Excel on Windows writes for a plain "CSV" in Western European and
// American locales, which makes it the likeliest encoding of a file that is
// not Unicode.
const FALLBACK_ENCODING = 'windows-1252'

const BYTE_ORDER_MARKS = [
  { encoding: 'utf-8', bytes: Buffer.from([0xef, 0xbb, 0xbf]) },
  { encoding: 'utf-16le', bytes: Buffer.from([0xff, 0xfe]) },
  { encoding: 'utf-16be', bytes: Buffer.from([0xfe, 0xff]) },
]

// UTF-32 has no decoder, and its little endian mark begins with the UTF-16 one
const UTF32_BYTE_ORDER_MARKS = [Buffer.from([0xff, 0xfe, 0x00, 0x00]), Buffer.from([0x00, 0x00, 0xfe, 0xff])]

// How much of the start of a file is searched for the zero bytes of UTF-16
const SAMPLE_BYTES = 64 * 1024

class InvalidEncodingError extends Error {
  constructor(encoding: string) {
    super(`The file is not valid ${encodingName(encoding)}. Choose a different File Encoding, or turn on "Replace invalid characters".`)
    this.name = 'InvalidEncodingError'
  }
}

/**
 * Yields the text of a file, decoded chunk by chunk so that a character split
 * across two reads stays whole. A leading byte order mark is dropped.
 * @throws {InvalidEncodingError} at the first bytes that are not valid in
 * `encoding`, unless `replaceInvalid` turns them into replacement characters
 */
async function* decodeFile(fileName: string, encoding: string, replaceInvalid = false): AsyncGenerator<string> {
  const decoder = new TextDecoder(encoding, { fatal: !replaceInvalid })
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

// What may stand between a closing quote and the separator or line ending after it
const AFTER_QUOTE = ' \t\r'

/**
 * Moves the carriage return, spaces and tabs that a chunk ends with to the
 * start of the next chunk. The CSV parser reports a malformed quote when a
 * chunk ends between a closing quote and the whole of what follows it, as it
 * does between the two characters of a Windows line ending.
 */
async function* keepLineEndingsWhole(chunks: AsyncIterable<string>): AsyncGenerator<string> {
  let held = ''
  for await (const chunk of chunks) {
    const text = held + chunk
    let end = text.length
    while (end > 0 && AFTER_QUOTE.includes(text[end - 1])) end--
    held = text.slice(end)
    if (end > 0) yield text.slice(0, end)
  }
  if (held) yield held
}

/**
 * A stream of the file's text, in chunks that a CSV parser can take one at a
 * time. Bytes that are not valid in `encoding` fail it with an
 * InvalidEncodingError, or with `replaceInvalid` come out as U+FFFD.
 */
export function createDecodedStream(fileName: string, encoding: string, { replaceInvalid = false } = {}): Readable {
  return Readable.from(keepLineEndingsWhole(decodeFile(fileName, encoding, replaceInvalid)))
}

async function isValidIn(fileName: string, encoding: string): Promise<boolean> {
  try {
    for await (const _text of decodeFile(fileName, encoding)) {
      // Decoding the file to its end is the check
    }
    return true
  } catch (err) {
    if (err instanceof InvalidEncodingError) return false
    throw err
  }
}

async function readStart(fileName: string, length: number): Promise<Buffer> {
  const file = await fs.promises.open(fileName, 'r')
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(length), 0, length, 0)
    return buffer.subarray(0, bytesRead)
  } finally {
    await file.close()
  }
}

/**
 * UTF-16 stores an ASCII character as its own byte beside a zero byte, and a
 * CSV has ASCII separators, digits, spaces and line breaks throughout. So the
 * zero bytes of a UTF-16 file are frequent, at least one for every ten
 * characters, and mostly on the same side of their two byte units, which
 * gives the byte order. The few on the other side belong to characters such
 * as 一 (U+4E00). Stray zero bytes in another file are rare, and padding
 * falls on both sides alike.
 */
function guessUtf16(start: Buffer): string | null {
  let even = 0
  let odd = 0
  start.forEach((byte, index) => {
    if (byte !== 0) return
    if (index % 2 === 0) even++
    else odd++
  })
  const most = Math.max(even, odd)
  const least = Math.min(even, odd)
  const frequent = most > 0 && most * 10 >= start.length / 2
  const oneSided = least * 4 <= most
  if (!frequent || !oneSided) return null
  return even > odd ? 'utf-16be' : 'utf-16le'
}

/**
 * Tells a UTF-8 file with a few bad bytes from a file in another encoding.
 * UTF-8 spends at least two bytes on every character above ASCII. Text in a
 * legacy encoding hardly ever forms a UTF-8 sequence by accident, so nearly
 * every one of its bytes above ASCII is replaced by a character of its own.
 */
async function isMostlyUtf8(fileName: string): Promise<boolean> {
  let ascii = 0
  let others = 0
  for await (const text of decodeFile(fileName, 'utf-8', true)) {
    for (let index = 0; index < text.length; index++) {
      if (text.charCodeAt(index) > 0x7f) others++
      else ascii++
    }
  }
  // An ASCII byte always decodes to itself, which leaves the bytes above ASCII
  const { size } = await fs.promises.stat(fileName)
  return others * 3 <= (size - ascii) * 2
}

/**
 * A byte order mark names the encoding, and a file that reads as UTF-8 from
 * start to end is UTF-8, unless it has zero bytes, which text in UTF-8 does
 * not. Everything else is a guess: UTF-16 from its zero bytes, UTF-8 for a
 * file with only a few bytes that are not, and Windows-1252 for the rest.
 */
export async function detectFileEncoding(fileName: string): Promise<DetectedEncoding> {
  const start = await readStart(fileName, SAMPLE_BYTES)

  if (UTF32_BYTE_ORDER_MARKS.some((bytes) => start.subarray(0, bytes.length).equals(bytes))) {
    throw new Error('UTF-32 files are not supported. Save the file as UTF-8 to import it.')
  }

  const mark = BYTE_ORDER_MARKS.find(({ bytes }) => start.subarray(0, bytes.length).equals(bytes))
  if (mark) return { encoding: mark.encoding, guessed: false }

  // Before the UTF-8 check, which the zero bytes of UTF-16 pass
  const utf16 = guessUtf16(start)
  if (utf16) return { encoding: utf16, guessed: true }

  if (await isValidIn(fileName, 'utf-8')) return { encoding: 'utf-8', guessed: start.includes(0) }

  const encoding = (await isMostlyUtf8(fileName)) ? 'utf-8' : FALLBACK_ENCODING
  return { encoding, guessed: true }
}
