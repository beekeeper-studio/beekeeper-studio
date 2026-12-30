import { describe, it, expect } from "vitest";
import { BigQueryClient, parseRowData } from '@/lib/db/clients/bigquery'
import { foreignKeyColumnsSql } from '@/lib/db/clients/bigquery/scripts'

describe("BigQuery unit tests", () => {
  describe("parseRowData", () => {
    it("should pass through primitive values unchanged", () => {
      const data = [{ id: 1, name: "beekeeper", active: true, missing: null }]
      expect(parseRowData(data)).toEqual([
        { id: 1, name: "beekeeper", active: true, missing: null },
      ])
    })

    it("should unwrap objects that expose a `value` property", () => {
      // BigQuery wraps DATE/TIMESTAMP/etc. as objects with a `value` string
      const data = [{ created: { value: "2026-06-24" } }]
      expect(parseRowData(data)).toEqual([{ created: "2026-06-24" }])
    })

    it("should call toFixed() on big.js 'Big' numerics", () => {
      // NUMERIC / BIGNUMERIC come back as big.js Big instances, which
      // serialize via toFixed() rather than exposing a `value` property
      const big = { toFixed: () => "12345.6789" }
      const data = [{ amount: big }]
      expect(parseRowData(data)).toEqual([{ amount: "12345.6789" }])
    })

    it("should prefer `value` over toFixed when both are present", () => {
      const both = { value: "wrapped", toFixed: () => "fixed" }
      const data = [{ col: both }]
      expect(parseRowData(data)).toEqual([{ col: "wrapped" }])
    })

    it("should leave plain objects without `value`/`toFixed` untouched", () => {
      const nested = { a: 1, b: 2 }
      const data = [{ payload: nested }]
      expect(parseRowData(data)).toEqual([{ payload: { a: 1, b: 2 } }])
    })

    it("should not treat null as an object", () => {
      const data = [{ nothing: null }]
      expect(parseRowData(data)).toEqual([{ nothing: null }])
    })

    it("should handle mixed columns and multiple rows", () => {
      const data = [
        {
          id: 1,
          price: { toFixed: () => "9.99" },
          created: { value: "2026-01-01" },
          label: "first",
        },
        {
          id: 2,
          price: { toFixed: () => "0.00" },
          created: { value: "2026-12-31" },
          label: "second",
        },
      ]
      expect(parseRowData(data)).toEqual([
        { id: 1, price: "9.99", created: "2026-01-01", label: "first" },
        { id: 2, price: "0.00", created: "2026-12-31", label: "second" },
      ])
    })

    it("should return an empty array for empty input", () => {
      expect(parseRowData([])).toEqual([])
    })
  })

  describe("composite foreign keys", () => {
    it("pairs referenced columns by position in the catalog query", () => {
      const sql = foreignKeyColumnsSql('`dataset`').replace(/\s+/g, ' ')

      expect(sql).toContain('JOIN `dataset`.INFORMATION_SCHEMA.TABLE_CONSTRAINTS AS pk_constraint')
      expect(sql).toContain('JOIN `dataset`.INFORMATION_SCHEMA.KEY_COLUMN_USAGE AS pk')
      expect(sql).toContain('pk.ordinal_position = f.position_in_unique_constraint')
      expect(sql).toContain('t.column_name = pk.column_name')
    })

    it("groups rows returned for a composite key without cross-pairing columns", () => {
      const client = new BigQueryClient(null, null)
      const rows = [
        {
          constraint_name: 'order_lines_order_fk',
          from_table: 'order_lines',
          from_column: 'order_id',
          ordinal_position: 1,
          to_table: 'orders',
          to_column: 'id',
        },
        {
          constraint_name: 'order_lines_order_fk',
          from_table: 'order_lines',
          from_column: 'line_no',
          ordinal_position: 2,
          to_table: 'orders',
          to_column: 'line_no',
        },
      ]

      const keys = client['parseForeignKeys'](rows)

      expect(keys).toHaveLength(1)
      expect(keys[0]).toMatchObject({
        constraintName: 'order_lines_order_fk',
        fromTable: 'order_lines',
        fromColumn: ['order_id', 'line_no'],
        toTable: 'orders',
        toColumn: ['id', 'line_no'],
        isComposite: true,
      })
    })
  })
})
