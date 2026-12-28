import Papa, { ParseError, ParseLocalConfig, ParseResult } from 'papaparse'
import Import from "@/lib/import"
import { DetectedEncoding } from '@/lib/import/encodings'
import { createDecodedStream, detectFileEncoding } from '../fileEncoding'
import rawLog from '@bksLogger'
const log = rawLog.scope('CSVImporter')

/**
 * The errors Papa reports for a chunk that stop an import, as one message. A
 * separator that is not detected does not stop it: a file with one column has
 * none, and Papa then reads the file as separated by commas
 */
function parseErrorMessage(errors: ParseError[]): string | null {
  const messages = new Set<string>()
  for (const error of errors ?? []) {
    if (error?.code !== 'UndetectableDelimiter') messages.add(error?.message || String(error))
  }
  return messages.size > 0 ? Array.from(messages).join(', ') : null
}

export default class extends Import {
  error: string;

  constructor(filePath, options, connection, table) {
    super(filePath, options, connection, table)
  }

  async importFile(createTableSql = null) {
    // The whole file is checked before the client begins, because not every
    // database can roll back the table it creates or empties first
    const options = this.options
    const encoding = await this.resolveEncoding(this.fileName)

    // The file is read in the encoding it was checked in
    this.options = { ...options, encoding }
    try {
      await this.checkFile()
      await super.importFile(createTableSql)
    } finally {
      this.options = options
    }
  }

  /** Reads the whole file and imports none of it, to refuse a file that would stop the import part way */
  private async checkFile(): Promise<void> {
    let error: string | null = null
    const chunk = ({ errors }, parser) => {
      error = parseErrorMessage(errors)
      if (error) parser.abort()
    }
    await this.parse(this.fileName, { ...this.getImporterOptions({ isPreview: false }), chunk })
    if (error) throw new Error(`Import aborted: ${error}`)
  }

  async read(options: any, executeOptions?: any, fileToImport = null): Promise<any> {
    if (!options.preview) {
       options.chunk = (async ({ data, errors }, parser) => {
        if (!executeOptions.connection && !executeOptions.transaction && !executeOptions.request) {
          this.error = "No connection available";
          parser.abort();
          return;
        }

        // None of the rows read with a malformed row are written
        const parseError = parseErrorMessage(errors)
        if (parseError) {
          this.logger().error('csv file read error', errors)
          this.error = parseError
          parser.abort();
          return;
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

    // aborted or a thrown error will tell the "importFile" function if it should commit or rollback
    const result = await this.parse(fileToImport ?? this.fileName, options)
    return {
      aborted: result?.meta?.aborted,
      error: this.error,
      data: result?.data,
      meta: result?.meta
    }
  }

  /** Parses the file as text in its encoding, which throws for a file that can't be read as that */
  private async parse(fileName: string, config: ParseLocalConfig): Promise<ParseResult<any>> {
    const encoding = await this.resolveEncoding(fileName)
    const replaceInvalid = Boolean(this.options.replaceInvalidCharacters)

    return new Promise((resolve, reject) => {
      const textStream = createDecodedStream(fileName, encoding, { replaceInvalid })
      let failed = false
      const error = (err) => {
        failed = true
        reject(err)
      }
      const complete = (result: ParseResult<any>) => {
        // Papa keeps the stream flowing after an abort or the last preview row
        textStream.destroy()
        resolve(result)
      }
      // Papa goes on to parse what it had read before the file failed, and by
      // then the import has been rolled back
      const chunk = config.chunk && ((results, parser) => failed ? parser.abort() : config.chunk(results, parser))
      try {
        Papa.parse(textStream, {...config, chunk, complete, error})
      } catch (err) {
        error(err?.message ?? err)
      }
    })
  }

  async getPreview(): Promise<void> {
    return await this.read(this.getImporterOptions({ isPreview: true }))
  }

  async detectEncoding(): Promise<DetectedEncoding> {
    return await detectFileEncoding(this.fileName)
  }

  /** The encoding chosen in the import options, or failing that the one detected from the file */
  private async resolveEncoding(fileName: string): Promise<string> {
    return this.options.encoding ?? (await detectFileEncoding(fileName)).encoding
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
