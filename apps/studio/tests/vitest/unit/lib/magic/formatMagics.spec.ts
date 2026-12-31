import { describe, it, expect, beforeAll } from 'vitest'
import UnixTimeMagic from '@/lib/magic/magics/format_magics/UnixTimeMagic'
import MoneyMagic from '@/lib/magic/magics/format_magics/MoneyMagic'

function format(magic, columnName: string, value: unknown): string {
  const column = magic.render(columnName.split('__'))
  return column.formatter({ getValue: () => value }, column.formatterParams, () => undefined)
}

describe('format query magics', () => {
  beforeAll(() => {
    // the money and unixtime formatters read the app locale from here
    (window as any).platformInfo = { locale: 'en-US' }
  })

  describe('unixtime', () => {
    it('formats a timestamp', () => {
      expect(format(UnixTimeMagic, 'created__format__unixtime__utc__iso', 1745019116))
        .toBe('2025-04-18T23:31:56.000Z')
      expect(format(UnixTimeMagic, 'created__format__unixtime__ms__utc__iso', '1745019116000'))
        .toBe('2025-04-18T23:31:56.000Z')
    })

    it('keeps zero as the epoch', () => {
      expect(format(UnixTimeMagic, 'created__format__unixtime__utc__iso', 0))
        .toBe('1970-01-01T00:00:00.000Z')
    })

    it('shows NULL for null and undefined instead of the epoch', () => {
      for (const value of [null, undefined]) {
        expect(format(UnixTimeMagic, 'created__format__unixtime__utc__iso', value))
          .toBe('<span class="null-value">(NULL)</span>')
        expect(format(UnixTimeMagic, 'created__format__unixtime', value))
          .toBe('<span class="null-value">(NULL)</span>')
      }
    })

    it('shows EMPTY for an empty string instead of the epoch', () => {
      expect(format(UnixTimeMagic, 'created__format__unixtime__utc__iso', ''))
        .toBe('<span class="null-value">(EMPTY)</span>')
    })

    it('still shows NaN for text that is not a number', () => {
      expect(format(UnixTimeMagic, 'created__format__unixtime', 'abc')).toBe('NaN')
    })
  })

  describe('money', () => {
    it('formats an amount', () => {
      expect(format(MoneyMagic, 'price__format__money', 12.5)).toBe('$12.50')
      expect(format(MoneyMagic, 'price__format__money__eur', '3')).toBe('€3.00')
    })

    it('keeps zero as an amount', () => {
      expect(format(MoneyMagic, 'price__format__money', 0)).toBe('$0.00')
    })

    it('shows NULL for null and undefined instead of $0.00', () => {
      for (const value of [null, undefined]) {
        expect(format(MoneyMagic, 'price__format__money', value))
          .toBe('<span class="null-value">(NULL)</span>')
      }
    })

    it('shows EMPTY for an empty string instead of $0.00', () => {
      expect(format(MoneyMagic, 'price__format__money', ''))
        .toBe('<span class="null-value">(EMPTY)</span>')
    })
  })
})
