import fs from 'fs'
import { Transform, TransformCallback } from 'stream'
import Papa, { ParseLocalConfig, ParseResult } from 'papaparse'
import Import from "@/lib/import"
import rawLog from '@bksLogger'
const log = rawLog.scope('CSVImporter')

type SupportedCsvEncoding = 'utf-8' | 'utf-16le' | 'utf-16be'

function detectCsvEncodingFromBom(header: Buffer): SupportedCsvEncoding {
  if (header.length >= 4) {
    if (header[0] === 0xff && header[1] === 0xfe && header[2] === 0x00 && header[3] === 0x00) {
      throw new Error('Unsupported CSV encoding (UTF-32LE). Please save or convert the file as UTF-8 or UTF-16 and try again.')
    }
    if (header[0] === 0x00 && header[1] === 0x00 && header[2] === 0xfe && header[3] === 0xff) {
      throw new Error('Unsupported CSV encoding (UTF-32BE). Please save or convert the file as UTF-8 or UTF-16 and try again.')
    }
  }
  if (header.length >= 2) {
    if (header[0] === 0xff && header[1] === 0xfe) {
      return 'utf-16le'
    }
    if (header[0] === 0xfe && header[1] === 0xff) {
      return 'utf-16be'
    }
  }
  return 'utf-8'
}

function formatDecodeError(encoding: SupportedCsvEncoding): Error {
  if (encoding === 'utf-8') {
    return new Error(
      'CSV file is not valid UTF-8. Please save or convert the file as UTF-8 (or UTF-16 with BOM) and try again.'
    )
  }
  return new Error(
    `CSV file is not valid ${encoding.toUpperCase()}. Please check the file encoding and try again.`
  )
}

function isReadableStream(value: unknown): value is fs.ReadStream {
  return (
    value !== null &&
    typeof value === 'object' &&
    typeof (value as fs.ReadStream).pipe === 'function' &&
    typeof (value as fs.ReadStream).on === 'function'
  )
}

function createDecodedCsvStream(fileName: string): { rawStream: fs.ReadStream; decodedStream: Transform | fs.ReadStream } {
  const rawStream = fs.createReadStream(fileName)
  if (!isReadableStream(rawStream)) {
    return { rawStream, decodedStream: rawStream }
  }
  let bomBuffer: Buffer | null = Buffer.alloc(0)
  let encoding: SupportedCsvEncoding | null = null
  let decoder: TextDecoder | null = null

  const decodeBytes = (bytes: Buffer, stream: boolean): string => {
    try {
      return decoder!.decode(bytes, { stream })
    } catch {
      throw formatDecodeError(encoding!)
    }
  }

  const initDecoder = (initialBytes: Buffer): void => {
    encoding = detectCsvEncodingFromBom(initialBytes)
    decoder = new TextDecoder(encoding, { fatal: true })
  }

  const decodedStream = new Transform({
    encoding: 'utf8',
    transform(chunk: Buffer | string, _enc: BufferEncoding, callback: TransformCallback) {
      try {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
        if (!decoder) {
          bomBuffer = bomBuffer && bomBuffer.length > 0 ? Buffer.concat([bomBuffer, buf]) : buf
          if (bomBuffer.length < 4) {
            callback()
            return
          }
          initDecoder(bomBuffer)
          const text = decodeBytes(bomBuffer, true)
          bomBuffer = null
          if (text) this.push(text)
          callback()
          return
        }
        const text = decodeBytes(buf, true)
        if (text) this.push(text)
        callback()
      } catch (err) {
        callback(err instanceof Error ? err : new Error(String(err)))
      }
    },
    flush(callback: TransformCallback) {
      try {
        if (!decoder) {
          if (!bomBuffer || bomBuffer.length === 0) {
            callback()
            return
          }
          initDecoder(bomBuffer)
          const text = decodeBytes(bomBuffer, false)
          bomBuffer = null
          if (text) this.push(text)
          callback()
          return
        }
        const tail = decodeBytes(Buffer.alloc(0), false)
        if (tail) this.push(tail)
        callback()
      } catch (err) {
        callback(err instanceof Error ? err : new Error(String(err)))
      }
    }
  })

  rawStream.on('error', (err) => {
    decodedStream.destroy(err)
  })
  decodedStream.on('error', () => {
    rawStream.destroy()
  })
  decodedStream.on('close', () => {
    rawStream.destroy()
  })

  rawStream.pipe(decodedStream)
  return { rawStream, decodedStream }
}

export default class extends Import {
  error: string;

  constructor(filePath, options, connection, table) {
    super(filePath, options, connection, table)
  }

  read(options: any, executeOptions?: any, fileToImport = null): Promise<any> {
    if (!options.preview) {
       options.chunk = (async ({ data, errors }, parser) => {
        if (!executeOptions.connection && !executeOptions.transaction && !executeOptions.request) {
          this.error = "No connection available";
          parser.abort();
          return;
        }

        if (errors && errors.length > 0) {
          this.logger().error('csv file read error', errors)
          const errorSet = new Set()
          errors.forEach(e => {
            errorSet.add(e?.message || String(e))
          })
          this.error = Array.from(errorSet).join(', ');
          parser.abort();
        }

        if (!data || data?.length == 0) return;
        log.info(`Importing ${data?.length} records`)

        const importData = [];
        if (this.connection.connectionType === 'firebird') {
          this.mapData(data).forEach((value) => {
            importData.push({
              data: [value],
              table: this.table.name,
              schema: this.table.schema || null
            })
          })
        } else {
          importData.push({
            data: this.mapData(data),
            table: this.table.name,
            schema: this.table.schema || null
          })
        }
      
        parser.pause()
        try {
          const updatedImportScriptOptions = {
            ...this.importScriptOptions,
            executeOptions: {
              multiple: true,
              ...executeOptions
            }
          }

          const importSQL = await this.connection.getImportSQL(importData, this.table.name, this.table.schema || null, updatedImportScriptOptions.storeValues.runAsUpsert);
          await this.connection.importLineReadCommand(this.table, importSQL, updatedImportScriptOptions)
        } catch (err) {
          this.error = err;
          parser.abort()
          return;
        }
        parser.resume()
      }).bind(this);     
    }

    // complete or error will tell the "importFile" function if it should commit or rollback
    const fileName = fileToImport ?? this.fileName

    return new Promise((resolve, error) => {
      let rawStream: fs.ReadStream | null = null
      let decodedStream: Transform | fs.ReadStream | null = null
      const cleanup = () => {
        if (typeof decodedStream?.destroy === 'function') decodedStream.destroy()
        if (typeof rawStream?.destroy === 'function') rawStream.destroy()
      }
      const complete = (result: ParseResult<any>) => {
        cleanup()
        resolve({
          aborted: result?.meta?.aborted,
          error: this.error,
          data: result?.data,
          meta: result?.meta
        })
      }
      const onError = (err: any) => {
        cleanup()
        error(err)
      }
      try {
        ({ rawStream, decodedStream } = createDecodedCsvStream(fileName))
        Papa.parse(decodedStream, {...options, complete: complete.bind(this), error: onError})
      } catch (err) {
        cleanup()
        error(err?.message ?? err)
      }
    })
  }

  async getPreview(): Promise<void> {
    return await this.read(this.getImporterOptions({ isPreview: true }))
  }

  getImporterOptions({ isPreview = false }) {
    const options: ParseLocalConfig = {
      delimiter: this.options.columnDelimeter,
      quoteChar: this.options.quoteCharacter,
      escapeChar: this.options.escapeCharacter,
      newline: this.options.newlineCharacter,
      header: this.options.useHeaders,
      skipEmptyLines: true,
      complete: null
    }

    if (isPreview) {
      options.preview = 10
    }

    return options
  }

  async validateFile() {
    // return await this.read(this.getImporterOptions({isValidate: true}))
  }

  allowChangeSettings() {
    return true
  }

  autodetectedSettings() {
    return {
      columnDelimeter: true,
      quoteCharacter: false,
      escapeCharacter: false,
      newlineCharacter: true
    }
  }
}
