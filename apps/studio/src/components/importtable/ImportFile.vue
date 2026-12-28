<template>
  <div class="import mini-wrap">
    <form class="import-section-wrapper card-flat padding">
      <h3 class="card-title">
        Choose file
      </h3>
      <div class="form-group">
        <label for="fileName">Select File To Import (.csv, .xlsx, .json, .jsonl only)</label>
        <file-picker
          :value="fileName"
          @input="chooseFile"
          :options="filePickerOptions"
          class="file-picker-wrapper"
        />
      </div>

      <section v-if="fileName != null">
        <div class="form-group">
          <label class="checkbox-group">
            <input
              type="checkbox"
              v-model="trimWhitespaces"
              class="form-control"
            > Automatically Trim Whitespace
          </label>
        </div>
        <div
          class="form-group"
          v-if="hasEncoding"
        >
          <label for="import-encoding">File Encoding</label>
          <select
            id="import-encoding"
            v-model="encoding"
          >
            <option :value="null">
              {{ autoDetectLabel }}
            </option>
            <option
              v-for="option in encodings"
              :key="option.value"
              :value="option.value"
            >
              {{ encodingLabel(option) }}
            </option>
          </select>
          <div
            class="alert alert-warning"
            v-if="encodingIsGuessed"
          >
            <i class="material-icons">error_outline</i>
            <div class="alert-body">
              Encoding not certain, so {{ detectedEncodingName }} is assumed. Choose another encoding if the preview shows the wrong characters.
            </div>
          </div>
        </div>
        <div
          class="form-group"
          v-if="hasEncoding"
        >
          <label class="checkbox-group">
            <input
              type="checkbox"
              v-model="replaceInvalidCharacters"
              class="form-control"
            > Replace invalid characters with �
          </label>
        </div>
        <toggle-form-area
          title="Auto Detect Separators"
          :hide-toggle="true"
          :expanded="!isAutodetect"
        >
          <template #header>
            <x-switch
              @click.prevent="isAutodetect = !isAutodetect"
              :toggled="isAutodetect"
            />
          </template>
          <template>
            <!--
              Go through these and each file type should have a default they can detect through whatever means.
              Add an object or something to handle in the specific importer file to get what is necessary and autofill it
              or at least tell Vue what is auto-setupable(?) and let the user change it if they so choose
            -->
            <div class="row gutter">
              <div class="col s6">
                <div class="form-group">
                  <label for="columnDelimeter">
                    Column Separator
                  </label>
                  <input
                    type="text"
                    class="form-control"
                    name="columnDelimeter"
                    v-model="columnDelimeter"
                  >
                </div>
                <div class="form-group">
                  <label for="quoteCharacter">
                    Text Quote Character
                  </label>
                  <input
                    type="text"
                    class="form-control"
                    name="quoteCharacter"
                    v-model="quoteCharacter"
                  >
                </div>
              </div>
              <div class="col s6">
                <div class="form-group">
                  <label for="escapeCharacter">
                    Escape Character
                  </label>
                  <input
                    type="text"
                    class="form-control"
                    name="escapeCharacter"
                    v-model="escapeCharacter"
                  >
                </div>
                <div class="form-group">
                  <label for="newlineCharacter">
                    Newline Character
                  </label>
                  <input
                    type="text"
                    class="form-control"
                    name="newlineCharacter"
                    v-model="newlineCharacter"
                  >
                </div>
              </div>
            </div>
          </template>
        </toggle-form-area>
        <div class="options-wrapper flex-row">
          <toggle-form-area title="Null Value Detection">
            <label>Select which values should be interpreted as NULL</label>
            <fieldset class="form-group row gutters">
              <div class="col s6">
                <label class="checkbox-group">
                  <input
                    type="checkbox"
                    value=""
                    v-model="nullableValues"
                    class="form-control"
                  > Empty String
                </label>
                <label class="checkbox-group">
                  <input
                    type="checkbox"
                    value="NULL"
                    v-model="nullableValues"
                    class="form-control"
                  > "NULL"
                </label>
              </div>
              <div class="col s6">
                <label class="checkbox-group">
                  <input
                    type="checkbox"
                    value="NA"
                    v-model="nullableValues"
                    class="form-control"
                  > "NA"
                </label>
                <label class="checkbox-group">
                  <input
                    type="checkbox"
                    value="-"
                    v-model="nullableValues"
                    class="form-control"
                  > "-"
                </label>
              </div>
            </fieldset>
          </toggle-form-area>
        </div>
        <div
          class="options-wrapper flex-row"
          v-if="this.fileType === 'xlsx'"
        >
          <toggle-form-area title="Select Sheet to import">
            <label>Only 1 sheet can be imported at a time.</label>
            <fieldset class="form-group row gutters">
              <div class="col s6">
                <label
                  v-for="sheetName in this.sheets"
                  :key="sheetName"
                  class="checkbox-group"
                >
                  <input
                    type="radio"
                    :value="sheetName"
                    v-model="sheetSelected"
                    class="form-control"
                  > {{ sheetName }}
                </label>
              </div>
            </fieldset>
          </toggle-form-area>
        </div>
        <hr>

        <hr>
        <div class="import-cta-button-wrapper">
          <button
            class="btn btn-flat"
            type="button"
            @click.prevent="previewFile"
          >
            Preview File With Selection
          </button>
          <button
            class="btn btn-primary"
            type="button"
            :disabled="!this.fileName"
            @click.prevent="$emit('finish')"
          >
            <span>Map to Table</span>
            <span class="material-icons">
              keyboard_arrow_right
            </span>
          </button>
        </div>
      </section>
    </form>
    <div>
      <h3 v-show="tabulator">
        Parsed File Preview
      </h3>
      <div
        class="file-picker-wrapper"
        ref="tabulator"
      />
    </div>
  </div>
</template>

<script>
  import { mapGetters, mapState } from 'vuex'
  import { Tabulator, TabulatorFull } from 'tabulator-tables'
  import FilePicker from '@/components/common/form/FilePicker.vue'
  import Mutators from '../../mixins/data_mutators'
  import ToggleFormArea from '../common/ToggleFormArea.vue'
  import { ImportEncodings, encodingLabel, encodingName } from '@/lib/import/encodings'

  // The types of file that can be imported, as the extensions of their names
  const FILE_TYPES = ['csv', 'xlsx', 'json', 'jsonl']

  // In lower case, because DATA.CSV is a csv file too
  function fileTypeOf(fileName) {
    const splitFile = fileName.split('.')
    return splitFile[splitFile.length - 1].toLowerCase()
  }

  export default {
    components: {
    FilePicker,
    ToggleFormArea
},
    mixins: [Mutators],
    props: {
      stepperProps: {
        type: Object,
        required: true,
        default: () => ({
          schema: null,
          table: null,
          tabId: null
        })
      }
    },
    data() {
      return {
        table: null,
        fileName: null,
        allowChangeSettings: false,
        columnDelimeter: null,
        quoteCharacter: null,
        escapeCharacter: null,
        newlineCharacter: null,
        nullableValues: [''],
        trimWhitespaces: true,
        importerId: null,
        isAutodetect: true,
        tabulator: null,
        sheetSelected: null,
        sheets: [],
        // Null leaves the importer to detect the encoding each time it reads
        // the file, which may be saved again while the import is set up
        encoding: null,
        // What the importer detects, for the form to show
        detectedEncoding: null,
        replaceInvalidCharacters: false
      }
    },
    computed: {
      ...mapGetters('imports', {'getImportOptions': 'getImportOptions'}),
      ...mapState('imports', {'tablesToImport': 'tablesToImport'}),
      ...mapState(['defaultSchema', 'connection']),
      filePickerOptions() {
        return {
          filters: [
            { name: 'Import Files', extensions: FILE_TYPES }
          ]
        }
      },
      fileType() {
        return this.fileName === null ? null : fileTypeOf(this.fileName)
      },
      hasEncoding() {
        return this.fileType === 'csv'
      },
      encodings() {
        return ImportEncodings
      },
      detectedEncodingName() {
        return this.detectedEncoding ? encodingName(this.detectedEncoding.encoding) : null
      },
      autoDetectLabel() {
        return this.detectedEncodingName ? `Auto Detect (${this.detectedEncodingName})` : 'Auto Detect'
      },
      encodingIsGuessed() {
        return this.encoding === null && Boolean(this.detectedEncoding?.guessed)
      }
    },
    watch: {
      async fileName () {
        const importOptions = {
          fileName: this.fileName,
          fileType: this.fileType
        }

        this.importerId = await this.$util.send('import/init', { options: importOptions })
        this.clearPreview()
        this.isAutodetect = true
        this.encoding = null
        this.detectedEncoding = null
        this.replaceInvalidCharacters = false
        this.allowChangeSettings = await this.$util.send('import/allowChangeSettings', { id: this.importerId })
        await this.setAutodetectOptions()
        if (importOptions.fileType === 'xlsx') {
          await this.setXLSX()
        }

        this.$emit('change', Boolean(this.fileName))
        if (this.hasEncoding) {
          await this.detectEncoding()
        }
      },
      async isAutodetect() {
        await this.setAutodetectOptions()
      }
    },
    methods: {
      encodingLabel,
      // A file of a type that nothing imports is not chosen, which leaves the file chosen before it
      chooseFile(fileName) {
        if (FILE_TYPES.includes(fileTypeOf(fileName))) {
          this.fileName = fileName
        } else {
          const supported = FILE_TYPES.map((fileType) => `.${fileType}`).join(', ')
          this.$noty.error(`File type not supported. Supported types: ${supported}`)
        }
      },
      async setXLSX() {
        this.sheets = await this.$util.send('import/excel/getSheets', { id: this.importerId })
        this.sheetSelected = this.sheets[0]
      },
      async detectEncoding() {
        const importerId = this.importerId
        try {
          const detectedEncoding = await this.$util.send('import/detectEncoding', { id: importerId })
          // Detection reads the whole file, so another file may have been chosen since
          if (importerId === this.importerId) this.detectedEncoding = detectedEncoding
        } catch (err) {
          this.$noty.error(`File encoding not detected: ${err.message}`)
        }
      },
      async previewFile() {
        const importOptions = {
          fileName: this.fileName,
          fileType: this.fileType,
          columnDelimeter: this.columnDelimeter,
          quoteCharacter: this.quoteCharacter,
          escapeCharacter: this.escapeCharacter,
          newlineCharacter: this.newlineCharacter,
          nullableValues: this.nullableValues,
          trimWhitespaces: this.trimWhitespaces,
          useHeaders: true,
          encoding: this.encoding,
          replaceInvalidCharacters: this.replaceInvalidCharacters
        }

        try {
          await this.$util.send('import/setOptions', { id: this.importerId, options: importOptions })
          const { data, columns } = await this.$util.send('import/getFilePreview', { id: this.importerId })
          const tableColumns = columns.map(column =>
            ({
              ...column,
              formatter: this.cellFormatter
            })
          )

          this.clearPreview()
          this.tabulator = new TabulatorFull(this.$refs.tabulator, {
            data: data,
            columns: tableColumns,
            renderHorizontal: 'virtual',
            placeholder: 'No Data',
            width: '100%',
            columnDefaults: {
              resizable: false,
              headerSort: false,
              editable: false
            }
          })
        } catch (err) {
          this.clearPreview()
          this.$noty.error(`File preview failed: ${err.message}`)
          return
        }

        // The file may have been saved again since it was chosen
        if (this.hasEncoding) await this.detectEncoding()
      },
      // Leaves nothing on screen of what an earlier file or selection read
      clearPreview() {
        this.tabulator?.destroy()
        this.tabulator = null
      },
      async setAutodetectOptions() {
        const isAutodetect = this.isAutodetect
        const autodetectedFields = await this.$util.send('import/getAutodetectedSettings', { id: this.importerId })
        // TODO: For different file types, might have to get from the importer class since ones that shouldn't be shown should be "null"
        const defaultFormat = {
          columnDelimeter: ',',
          quoteCharacter: '"',
          escapeCharacter: '"',
          newlineCharacter: '\\n'
        }

        for (const opt in defaultFormat) {
          if (autodetectedFields[opt] && isAutodetect) {
            this[opt] = null
          } else if (!isAutodetect && autodetectedFields[opt] || !autodetectedFields[opt] && this[opt] === null) {
            this[opt] = defaultFormat[opt]
          }
        }
      },
      importKey() {
        return `new-import-${this.stepperProps.tabId}`
      },
      canContinue() {
        return Boolean(this.fileName)
      },
      async onNext() {
        if (!this.importerId) {
          return
        }
        
        const storeOptions = await this.tablesToImport.get(this.importKey())
        const importData = {
          table: `new-import-${this.stepperProps.tabId}`,
          importProcessId: this.importerId,
          importOptions: {
            fileName: this.fileName,
            columnDelimeter: this.columnDelimeter,
            quoteCharacter: this.quoteCharacter,
            escapeCharacter: this.escapeCharacter,
            newlineCharacter: this.newlineCharacter,
            nullableValues: this.nullableValues,
            trimWhitespaces: this.trimWhitespaces,
            useHeaders: true,
            fileType: this.fileType,
            encoding: this.encoding,
            replaceInvalidCharacters: this.replaceInvalidCharacters,
            table: storeOptions.table,
            createNewTable: storeOptions.createNewTable
          }
        }

        await this.$util.send('import/setOptions', { id: this.importerId, options: importData.importOptions })
        return await this.$store.commit('imports/upsertImport', importData)
      }
    }
  }
</script>
