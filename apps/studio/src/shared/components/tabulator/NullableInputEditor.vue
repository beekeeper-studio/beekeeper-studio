<template>
  <div>
    <input
      v-if="!typeEditorActive"
      class="nullible-input"
      :placeholder="smartPlaceholder"
      ref="input"
      type="text"
      v-model="value"
      @blur.prevent="onBlur"
      @change.prevent="submit"
      @keydown="keydown"
    >
    <slot />
    <i
      class="material-icons clear"
      @mousedown.prevent.stop="clear"
      title="Nullify Value"
    >cancel</i>
  </div>
</template>
<script lang="ts">
import _ from 'lodash'
import Vue from 'vue'
import helpers from '@shared/lib/tabulator'
import rawLog from '@bksLogger'
import { BksField } from "@/lib/db/models";
import { isNumericDataType, typedArrayToString } from "@/common/utils";

const log = rawLog.scope('NullableInputEditor')

const floatTypes = [
  'float', 'double', 'double precision', 'dec', 'numeric', 'fixed'
]

export default Vue.extend({
  props: ['cell', 'params'],
  data() {
    return {
      value: null,
      rendered: false,
      everEdited: false,
      typeEditorActive: false
    }
  },
  computed: {
    smartPlaceholder() {
      if (_.isNil(this.value)) {
        return '(NULL)'
      } else if (this.value === '') {
        if (this.params.allowEmpty && !this.isEmptiedNumber()) {
          return '(EMPTY)'
        } else {
          return '(NULL)'
        }
      }
      return ''
    }
  },
  methods: {
    keydown(e: KeyboardEvent) {
      if (e.key === 'Backspace') {
        if (this.value === '') {
          this.value = null
        }
      } else if (e.key === 'Delete') {
        if (_.isNil(this.value) && this.params.allowEmpty) {
          this.value = ''
        }
      } else if (e.key === 'Enter') {
        this.submit(e)
      } else if (e.key === 'Tab') {
        this.$emit('value', this.isEmptiedNumber() ? null : this.value, e)
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        this.submit(e)
      } else if (e.key === 'Escape') {
        this.$emit('cancel', e)
      } else if (e.key === 'Home' || e.key === 'End') {
        // Move the caret in the input. Tabulator's scrollToStart and
        // scrollToEnd keybindings would otherwise call preventDefault on the
        // table. Tabulator's own input editor does the same.
        e.stopPropagation()
      } else {
        this.everEdited = true
      }
    },
    onBlur(e) {
      log.debug('blur, not submitting', e)
      this.$emit('cancel', e)
    },
    submit(event) {
      log.debug('nullable submitted')
      // some cases we always want null, never empty string
      if (this.params.allowEmpty === false && _.isEmpty(this.value)) {
        this.$emit('value', null, event)
      } else if (this.params.preserveObject) {
        try {
          this.$emit('value', JSON.parse(this.value), event)
        } catch (e) {
          const updateAnyway = this.params.onPreserveObjectFail?.(this.value)
          updateAnyway && this.$emit('value', this.value, event)
        }
      } else {
        let emitValue = this.value
        try {
          emitValue = this.parseValue()
        } catch (e) {
          log.error('Failed to parse value', this.value, e)
          this.$noty.error('Failed to parse value')
        } finally {
          this.$emit('value', emitValue, event)
        }
      }

    },
    clear(e) {
      this.typeEditorActive = false
      // nullifyInput is listened to by any slots which will then nullify the value and go through the whole submission process. Not having the below line caused sadness
      this.$emit('nullifyInput')
      this.$emit('value', null, e)
    },
    // An emptied number cell means NULL. A cell that held '' all along (SQLite
    // allows that) is not emptied, so passing through it changes nothing.
    isEmptiedNumber() {
      const { typeHint, preserveObject } = this.params
      if (preserveObject || typeof typeHint !== 'string') return false
      if (_.trim(this.value) !== '' || this.value === this.cell.getValue()) return false
      // the labels of a MySQL set can contain "int", and bit columns are not
      // prepared for NULL in every client
      if (/^(set|enum|bit)\b/.test(typeHint)) return false
      return (typeHint.includes('int') && !typeHint.includes('point'))
        || floatTypes.includes(typeHint)
        || isNumericDataType(typeHint)
    },
    parseValue() {
      const typeHint = this.params.typeHint;
      const bksField: BksField = this.params.bksField;
      if (bksField?.bksType === 'BINARY' || _.isTypedArray(this.cell.getValue())) {
        return typedArrayToString(this.value, this.params.binaryEncoding)
      }
      if (typeof typeHint !== 'string') {
        return this.value
      }
      if (this.isEmptiedNumber()) {
        return null
      }
      // nothing to parse, and parsing would give NaN, which ends up in the
      // query as a bare `nan`
      if (_.trim(this.value) === '') {
        return this.value
      }
      if (typeHint.includes('int') && !typeHint.includes('point') && !isNaN(this.value)) {
        return this.value > Number.MAX_SAFE_INTEGER ? this.value : parseInt(this.value);
      } else if (floatTypes.includes(typeHint)) {
        // text such as "-" is for the database to reject, as in int columns
        const number = parseFloat(this.value);
        return isNaN(number) ? this.value : number;
      } else {
        return this.value;
      }
    }
  },
  watch: {
    rendered() {
      if (this.rendered) {
        const cellValue = this.params.initialValue ?? this.cell.getValue()
        this.value = _.isNil(cellValue) ? null : helpers.niceString(cellValue)
        this.$nextTick(() => {
          this.$refs.input.focus();
          if (this.params.autoSelect) {

            this.$refs.input.select();
          }
        })
      }
    }
  },
  mounted() {
    // nothing really happens here, rendered watch is the real hook.

  },
  beforeDestroy() {
    // add some logging here if you wanna check there's no memory leak
  }
})
</script>
<style lang="scss" scoped>
  @import '../../../shared/assets/styles/_variables';

  div {
    position: relative;
    display: flex;
    align-items: center;
  }
  .nullible-input {
    padding-right: 18px!important;
  }
  .clear {
    position: absolute;
    right: 3px;
    font-size: 14px!important;
    width: 16px;
    text-align: center;
    margin-top: -1px;
    cursor: pointer;
    color: var(--btn-icon-fg);

    &:hover {
      color: var(--btn-icon-fg-hover);
    }
  }
</style>
