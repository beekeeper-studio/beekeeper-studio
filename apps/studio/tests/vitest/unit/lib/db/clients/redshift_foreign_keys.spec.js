import { describe, it, expect } from "vitest";
import { RedshiftClient } from "@/lib/db/clients/redshift";
import { foreignKeyColumnsSql } from "@/lib/db/clients/redshift/scripts";

describe("Redshift composite foreign keys", () => {
  it("pairs referencing and referenced columns through pg_constraint key positions", () => {
    const sql = foreignKeyColumnsSql.replace(/\s+/g, ' ');

    expect(sql).toContain('a.attnum = (c.conkey)[pos.n]');
    expect(sql).toContain('af.attnum = (c.confkey)[pos.n]');
    expect(sql).not.toContain('(SELECT kcu2.column_name');
  });

  it("groups rows returned for a composite key without cross-pairing columns", () => {
    const client = new RedshiftClient(null, null);
    const rows = [
      {
        constraint_name: 'order_lines_order_fk',
        from_schema: 'public',
        from_table: 'order_lines',
        from_column: 'order_id',
        to_schema: 'public',
        to_table: 'orders',
        to_column: 'id',
        ordinal_position: 1,
        on_update: 'NO ACTION',
        on_delete: 'NO ACTION',
      },
      {
        constraint_name: 'order_lines_order_fk',
        from_schema: 'public',
        from_table: 'order_lines',
        from_column: 'line_no',
        to_schema: 'public',
        to_table: 'orders',
        to_column: 'line_no',
        ordinal_position: 2,
        on_update: 'NO ACTION',
        on_delete: 'NO ACTION',
      },
    ];

    const keys = client.parseForeignKeys(rows);

    expect(keys).toHaveLength(1);
    expect(keys[0]).toMatchObject({
      constraintName: 'order_lines_order_fk',
      fromSchema: 'public',
      fromTable: 'order_lines',
      fromColumn: ['order_id', 'line_no'],
      toSchema: 'public',
      toTable: 'orders',
      toColumn: ['id', 'line_no'],
      isComposite: true,
    });
  });
});
