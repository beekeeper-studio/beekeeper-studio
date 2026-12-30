import fs from 'fs'
import readline from 'readline'
import _ from 'lodash'
import JSONImporter from "./json"

// Same limit as the JSON importer: Sqlite can't handle much more than this in a single query,
// and SQL Server only allows 1000 rows per INSERT ... VALUES
const BATCH_SIZE = 450

export default class extends JSONImporter {

  constructor(filePath, options, connection, table) {
    super(filePath, options, connection, table)
  }

  async read(options, executeOptions?: any) {
    const isPreview = options.isPreview ?? false
    let finalPreviewLines = []
    let batch = []
    // Header line of array-style files. The same importer is reused for previews (which can overlap) and the
    // import, so this has to belong to the read and not to the importer
    const arrayHeaders = []

    try {
      const readStream = fs.createReadStream(this.fileName)
      const updatedImportScriptOptions = {
        ...this.importScriptOptions,
        executeOptions: { 
          multiple: true,
          ...executeOptions
        }
      }
      const rl = readline.createInterface({
        input: readStream,
        crlfDelay: Infinity
      })

      for await (const line of rl) {
        try {
          const lineData = this.handleObjectParse(line, arrayHeaders)
          if (lineData && finalPreviewLines.length <= 10) {
            finalPreviewLines.push(lineData)
          }
          if (isPreview && finalPreviewLines.length === 10) {
            break;
          }
          
          // blank lines and the header line of array-style files don't have any data to import
          if (!isPreview && lineData !== null) {
            batch.push(lineData)
            if (batch.length >= BATCH_SIZE) {
              await this.importBatch(batch, updatedImportScriptOptions)
              batch = []
            }
          }
        } catch (err) {
          throw new Error(err)
        }
      }

      if (batch.length > 0) {
        await this.importBatch(batch, updatedImportScriptOptions)
      }

      if (isPreview && finalPreviewLines.length === 0) {
        return {
          meta: {
            fields: []
          },
          data: []
        }
      }
      if (isPreview) {
        return {
          meta: {
            fields: Object.keys(finalPreviewLines[0])
          },
          data: finalPreviewLines
        }
      }

      return {
        meta: {
          fields: Object.keys(finalPreviewLines[0])
        },
        data: finalPreviewLines
      }
    } catch (err) {
      this.logger().error('error reading jsonline file')
      throw new Error(err)
    } finally {
      finalPreviewLines = []
    }
  }

  async importBatch(rows, importScriptOptions) {
    // Firebird can't insert multiple rows in one statement, so it needs an insert object per row
    const importData = this.connection.connectionType === 'firebird'
      ? rows.map((row) => this.buildDataObj([row]))
      : [this.buildDataObj(rows)]
    const importSql = await this.connection.getImportSQL(importData, this.table.name, this.table.schema || null, importScriptOptions.storeValues.runAsUpsert)
    await this.connection.importLineReadCommand(this.table, importSql, importScriptOptions)
  }

  async getPreview() {
    return await this.read(this.getImporterOptions({isPreview: true}))
  }

  handleObjectParse(val, arrayHeaders) {
    if (!val || val === '') {
      return null
    }

    const parsedValue = JSON.parse(val)
    if (_.isArray(parsedValue) && arrayHeaders.length === 0) {
      arrayHeaders.push(...parsedValue)
      return null
    }

    if (_.isArray(parsedValue)) {
      return _.zipObject(arrayHeaders, parsedValue)
    } 

    return parsedValue
  }

}
