import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import { TabulatorFull } from 'tabulator-tables'
import NullableInputEditor from '@shared/components/tabulator/NullableInputEditor.vue'

/**
 * The editor's input inside a table that keeps Tabulator's default
 * keybindings, like the structure tabs (columns, relations, indexes).
 * jsdom does not lay out rows, so the editor goes straight into the table
 * element, where Tabulator listens for its keybindings.
 */
async function inputInTable() {
  const el = document.createElement('div')
  document.body.appendChild(el)
  const table = new TabulatorFull(el, {
    data: [],
    columns: [{ field: 'comment', title: 'comment' }],
  })
  await new Promise((resolve) => table.on('tableBuilt', resolve))

  const wrapper = mount(NullableInputEditor, {
    propsData: { cell: { getValue: () => 'a comment' }, params: {} },
  })
  el.appendChild(wrapper.element)

  const cleanup = () => {
    wrapper.destroy()
    table.destroy()
    el.remove()
  }
  return { input: wrapper.find('input').element as HTMLInputElement, cleanup }
}

// #3172: Home and End did nothing in the column comment input, because
// Tabulator's scrollToStart and scrollToEnd keybindings called
// preventDefault on the key press.
describe('NullableInputEditor', () => {
  it.each([
    ['Home', 36],
    ['End', 35],
  ])('leaves %s to the input', async (key, keyCode) => {
    const { input, cleanup } = await inputInTable()

    const event = new KeyboardEvent('keydown', { key, keyCode, bubbles: true, cancelable: true })
    input.dispatchEvent(event)
    cleanup()

    expect(event.defaultPrevented).toBe(false)
  })
})

// Types the value into a cell, leaves it with `key` and returns what the editor
// would save.
function savedValue(typeHint: string, typed: string | null, key = 'Enter', held: unknown = 1) {
  const wrapper = mount(NullableInputEditor, {
    propsData: { cell: { getValue: () => held }, params: { typeHint, allowEmpty: true } },
  })
  wrapper.setData({ value: typed })
  wrapper.find('input').trigger('keydown', { key })
  const [[value]] = wrapper.emitted('value')
  wrapper.destroy()
  return value
}

// #4115: emptying a number cell saved NaN, so the database answered with
// `column "nan" does not exist`.
describe('NullableInputEditor in number columns', () => {
  // the data types as the clients report them
  const numberTypes = [
    'int4(32,0)', 'int(11)', 'bigint(20) unsigned', 'uint64',
    'numeric', 'numeric(10,2)', 'decimal(10,2)', 'float', 'float8(53)', 'double', 'dec', 'money',
  ]

  it.each(numberTypes)('saves an emptied %s cell as NULL', (typeHint) => {
    for (const key of ['Enter', 'ArrowDown', 'Tab']) {
      expect(savedValue(typeHint, '', key)).toBeNull()
      expect(savedValue(typeHint, null, key)).toBeNull()
    }
    expect(savedValue(typeHint, '  ')).toBeNull()
  })

  it.each([
    ['int4(32,0)', '0', 0],
    ['int4(32,0)', '-12', -12],
    ['int8(64,0)', '9223372036854775807', '9223372036854775807'],
    ['double', '0', 0],
    ['numeric', '-1.5', -1.5],
    ['float', '1e5', 100000],
  ])('still parses %s input "%s"', (typeHint, typed, saved) => {
    expect(savedValue(typeHint, typed)).toBe(saved)
  })

  // the database can say what is wrong with these, NaN only confused it
  it.each([
    ['int4(32,0)', '-'],
    ['int4(32,0)', 'abc'],
    ['numeric', '-'],
    ['double', 'abc'],
    ['numeric', 'NaN'],
  ])('leaves %s input "%s" as typed', (typeHint, typed) => {
    expect(savedValue(typeHint, typed)).toBe(typed)
  })

  it.each(['text', 'varchar(255)', 'point'])('keeps an emptied %s cell an empty string', (typeHint) => {
    expect(savedValue(typeHint, '')).toBe('')
    expect(savedValue(typeHint, '', 'Tab')).toBe('')
  })

  // SQLite can hold '' in a number column
  it.each(['Enter', 'ArrowDown', 'Tab'])('does not change a cell that held an empty string on %s', (key) => {
    for (const typeHint of ['integer', 'numeric', 'real']) {
      expect(savedValue(typeHint, '', key, '')).toBe('')
      expect(savedValue(typeHint, null, key, '')).toBeNull()
    }
  })

  it.each(["set('internal','external')", 'bit(1)', 'bit(8)'])('keeps an emptied %s cell as it was before', (typeHint) => {
    expect(savedValue(typeHint, '', 'Enter')).toBe('')
    expect(savedValue(typeHint, '', 'Tab')).toBe('')
  })

  it('says (NULL), not (EMPTY), in an emptied number cell', async () => {
    const wrapper = mount(NullableInputEditor, {
      propsData: { cell: { getValue: () => 1 }, params: { typeHint: 'int4(32,0)', allowEmpty: true } },
    })
    await wrapper.setData({ value: '' })

    expect(wrapper.find('input').attributes('placeholder')).toBe('(NULL)')
    wrapper.destroy()
  })
})
