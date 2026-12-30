import { describe, it, expect, vi, beforeAll } from "vitest";
import { PostgresClient } from '@/lib/db/clients/postgresql'

describe("Postgres UNIT tests (no connection required)", () => {
  let client;

  beforeAll(async () => {
    client = new PostgresClient(null, null);
  })

  it("should pass a canary test", () => {
    expect(1).toBe(1)
  })

  it("Should parseRowQueryResult when array", () => {
    const data = {
      command: 'SELECT',
      columns: [{name: 'foo'}],
      rows: [['bananas'], ['apples']]
    }

    const expected = {
      rows: [{c0: 'bananas'}, {c0: 'apples'}],
      fields: [{id: 'c0', name: 'foo', dataType: 'user-defined'}],
      rowCount: 2,
      affectedRows: undefined,
      command: 'SELECT',
      text: 'SELECT foo FROM bar'
    }

    const command = {
      type: 'SELECT',
      text: 'SELECT foo FROM bar'
    }
    expect(client.parseRowQueryResult(data, command, true)).toStrictEqual(expected)
  })

  it("should parseRowQueryResult when object", () => {
    const data = {
      command: 'SELECT',
      columns: [{name: 'foo'}],
      rows: [{foo: 'bananas'}, {foo: 'apples'}]
    }

    const expected = {
      rows: [{foo: 'bananas'}, {foo: 'apples'}],
      fields: [{id: 'foo', name: 'foo', dataType: 'user-defined'}],
      rowCount: 2,
      affectedRows: undefined,
      command: 'SELECT',
      text: 'SELECT foo FROM bar'
    }

    const command = {
      type: 'SELECT',
      text: 'SELECT foo FROM bar'
    }
    expect(client.parseRowQueryResult(data, command, false)).toStrictEqual(expected)
  })

  it("qualifies a table or view rename with the selected schema", async () => {
    await expect(client.setElementNameSql('orders', 'purchases', 'TABLE', 'sales'))
      .resolves.toBe('ALTER TABLE "sales"."orders" RENAME TO "purchases";')
    await expect(client.setElementNameSql('orders', 'purchases', 'VIEW', 'sales'))
      .resolves.toBe('ALTER VIEW "sales"."orders" RENAME TO "purchases";')
    await expect(client.setElementNameSql('sales', 'billing', 'SCHEMA', 'sales'))
      .resolves.toBe('ALTER SCHEMA "sales" RENAME TO "billing";')
  })

  it("Should generate correct alter table rename statement", async () => {
    const input = {
      table: 'foo',
      schema: 'public',
      alterations: [
        {
          changeType: 'columnName',
          columnName: 'bar',
          newValue: 'baz'
        }
      ],
    }
    const result = await client.alterTableSql(input)
    const expected = 'ALTER TABLE "public"."foo" RENAME COLUMN "bar" TO "baz";'
    expect(result).toBe(expected)
  })

  it("Should generate correct alter table type change statement", async () => {
    const input = {
      table: 'foo',
      schema: 'public',
      alterations: [
        {
          changeType: 'dataType',
          columnName: 'bar',
          newValue: 'varchar(255)'
        }
      ]
    }
    const result = await client.alterTableSql(input);
    const expected = 'ALTER TABLE "public"."foo" ALTER COLUMN "bar" TYPE varchar(255);'
    expect(result).toBe(expected)
  })

  it("Should add a new column properly", async () => {
    const input = {
      table: 'foo',
      schema: 'public',
      adds: [
        {
          columnName: 'bar',
          dataType: 'varchar(255)',
          nullable: true,
          defaultValue: "'Hello Fella'"
        }
      ]
    }

    const result = await client.alterTableSql(input);
    const expected = 'ALTER TABLE "public"."foo" ADD COLUMN "bar" varchar(255) DEFAULT \'Hello Fella\' NULL;'
    expect(result).toBe(expected)
  })

  it("Should do everything at once", async () => {
    const input = {
      table: 'foo',
      schema: 'public',
      adds: [
        { columnName: 'a', dataType: 'int'}
      ],
      alterations: [
        { columnName:'b', changeType: 'dataType', newValue: 'char'},
        { columnName: 'd', changeType: 'comment', newValue: 'comment!'}
      ],
      drops: ['c']
    }
    const result = await client.alterTableSql(input)
    const expected = 'ALTER TABLE "public"."foo" ADD COLUMN "a" int NOT NULL, DROP COLUMN "c", ALTER COLUMN "b" TYPE char;COMMENT ON COLUMN "public"."foo"."d" IS \'comment!\';'
    expect(result).toBe(expected);
  })

  it("clears a column comment instead of storing the word null", async () => {
    const cleared = await client.alterTableSql({
      table: 'foo',
      schema: 'public',
      alterations: [
        { columnName: 'd', changeType: 'comment', newValue: null }
      ]
    })
    expect(cleared).toBe('COMMENT ON COLUMN "public"."foo"."d" IS NULL;')

    const empty = await client.alterTableSql({
      table: 'foo',
      schema: 'public',
      alterations: [
        { columnName: 'd', changeType: 'comment', newValue: '' }
      ]
    })
    expect(empty).toBe('COMMENT ON COLUMN "public"."foo"."d" IS \'\';')

    const literal = await client.alterTableSql({
      table: 'foo',
      schema: 'public',
      alterations: [
        { columnName: 'd', changeType: 'comment', newValue: 'null' }
      ]
    })
    expect(literal).toBe('COMMENT ON COLUMN "public"."foo"."d" IS \'null\';')
  })

  it("Should handle read-only permission errors gracefully and still return relations", async () => {
    // Mock the methods that might fail due to permission issues
    const mockRelations = [
      {
        constraintName: 'fk_test',
        fromTable: 'table1',
        fromSchema: 'public',
        fromColumn: 'id',
        toTable: 'table2',
        toSchema: 'public',
        toColumn: 'ref_id',
        onUpdate: 'NO ACTION',
        onDelete: 'CASCADE',
        isComposite: false
      }
    ];

    // Set up the client properly for testing
    client._defaultSchema = 'public';
    client.version = { number: 100000 }; // Mock a modern PostgreSQL version
    client.wrapTable = vi.fn().mockReturnValue('"public"."test_table"');

    // Mock methods that may fail with permission errors
    client.driverExecuteSingle = vi.fn().mockRejectedValue(new Error('permission denied for function pg_relation_size'));
    client.listTableIndexes = vi.fn().mockRejectedValue(new Error('permission denied'));
    client.listTableTriggers = vi.fn().mockRejectedValue(new Error('permission denied'));
    client.listTablePartitions = vi.fn().mockRejectedValue(new Error('permission denied'));
    client.getTableOwner = vi.fn().mockRejectedValue(new Error('permission denied'));

    // Mock getTableKeys to return relations successfully (this should work with read-only)
    client.getTableKeys = vi.fn().mockResolvedValue(mockRelations);

    const result = await client.getTableProperties('test_table', 'public');

    // Verify that relations are returned even when other properties fail
    expect(result.relations).toEqual(mockRelations);
    expect(result.indexes).toEqual([]);
    expect(result.triggers).toEqual([]);
    expect(result.partitions).toEqual([]);
    expect(result.owner).toBeNull();
    expect(result.indexSize).toBe(0);
    expect(result.size).toBe(0);
    expect(result.description).toBeNull();

    // Verify that permission warnings are included
    expect(result.permissionWarnings).toBeDefined();
    expect(result.permissionWarnings).toContain('Unable to retrieve table size and description due to insufficient permissions');
    expect(result.permissionWarnings).toContain('Unable to retrieve table indexes due to insufficient permissions');
    expect(result.permissionWarnings).toContain('Unable to retrieve table triggers due to insufficient permissions');
    expect(result.permissionWarnings).toContain('Unable to retrieve table partitions due to insufficient permissions');
    expect(result.permissionWarnings).toContain('Unable to retrieve table owner due to insufficient permissions');
    // Relations should succeed, so it should not have a warning for relations
    expect(result.permissionWarnings).not.toContain('Unable to retrieve table relations due to insufficient permissions');

    // Verify that all methods were called despite some failing
    expect(client.getTableKeys).toHaveBeenCalledWith('test_table', 'public');
    expect(client.listTableIndexes).toHaveBeenCalledWith('test_table', 'public');
    expect(client.listTableTriggers).toHaveBeenCalledWith('test_table', 'public');
    expect(client.listTablePartitions).toHaveBeenCalledWith('test_table', 'public');
    expect(client.getTableOwner).toHaveBeenCalledWith('test_table', 'public');
  })

  describe("table names containing quotes", () => {
    it("escapes the qualified name in the table size and description query", async () => {
      const pg = new PostgresClient(null, null)
      pg.version = { number: 160000 }
      pg.driverExecuteSingle = vi.fn().mockResolvedValue({
        rows: [{ index_size: '16384', table_size: '8192', description: "it's a table" }]
      })
      pg.listTableIndexes = vi.fn().mockResolvedValue([])
      pg.getTableKeys = vi.fn().mockResolvedValue([])
      pg.listTableTriggers = vi.fn().mockResolvedValue([])
      pg.listTablePartitions = vi.fn().mockResolvedValue([])
      pg.getTableOwner = vi.fn().mockResolvedValue('postgres')

      const result = await pg.getTableProperties("it's", "o'neil")

      const name = `'"o''neil"."it''s"'`
      expect(pg.driverExecuteSingle).toHaveBeenCalledWith(
        `SELECT pg_indexes_size(${name}) as index_size,` +
        `pg_relation_size(${name}) as table_size,` +
        `obj_description(${name}::regclass) as description`
      )
      expect(result.size).toBe(8192)
      expect(result.indexSize).toBe(16384)
      expect(result.description).toBe("it's a table")
      expect(result.permissionWarnings).toBeUndefined()
    })

    it("escapes the qualified name in the approximate row count query", () => {
      const pg = new PostgresClient(null, null)
      const countQuery = (table, schema) => pg.buildSelectTopQueries({
        table, schema, filters: undefined, version: { number: 160000 },
      }).countQuery.replace(/\s+/g, ' ').trim()

      expect(countQuery("it's", "o'neil"))
        .toBe(`SELECT reltuples as total FROM pg_class where oid = '"o''neil"."it''s"'::regclass`)
      expect(countQuery('say "hi"', 'public'))
        .toBe(`SELECT reltuples as total FROM pg_class where oid = '"public"."say ""hi"""'::regclass`)
    })
  })

  it("Should fetch the create script for the specific routine overload", async () => {
    client.driverExecuteSingle = vi.fn().mockResolvedValue({
      rows: [{ pg_get_functiondef: 'CREATE OR REPLACE FUNCTION public.foo(a integer) ...' }]
    });

    const result = await client.getRoutineCreateScript('foo', 'function', 'public', '16385');

    expect(client.driverExecuteSingle).toHaveBeenCalledWith(
      expect.stringContaining('AND p.oid = $3::oid'),
      { params: ['foo', 'public', '16385'] }
    );
    expect(result).toEqual(['CREATE OR REPLACE FUNCTION public.foo(a integer) ...']);
  })

  describe("parseForeignKeys (default BasicDatabaseClient mapping)", () => {
    it("reads the shared column names and normalizes catalog values", () => {
      const keys = client.parseForeignKeys([
        {
          constraint_name: 0,
          from_schema: null,
          from_table: "orders",
          from_column: "customer_id",
          to_table: "customers",
          to_column: "id",
          ordinal_position: "1",
          on_update: null,
          on_delete: "CASCADE",
        },
      ])

      expect(keys).toEqual([
        {
          constraintName: "0",
          fromSchema: "",
          fromTable: "orders",
          fromColumn: "customer_id",
          toSchema: "",
          toTable: "customers",
          toColumn: "id",
          onUpdate: undefined,
          onDelete: "CASCADE",
          isComposite: false,
        },
      ])
    })

    it("pairs the columns of a composite key by ordinal_position", () => {
      const base = { constraint_name: "child_fk", from_schema: "public", from_table: "child", to_schema: "public", to_table: "parent" }
      const keys = client.parseForeignKeys([
        { ...base, from_column: "ref_id2", to_column: "parent_id2", ordinal_position: 2 },
        { ...base, from_column: "ref_id1", to_column: "parent_id1", ordinal_position: 1 },
      ])

      expect(keys).toHaveLength(1)
      expect(keys[0]).toMatchObject({
        isComposite: true,
        fromColumn: ["ref_id1", "ref_id2"],
        toColumn: ["parent_id1", "parent_id2"],
      })
    })
  })

  describe("buildSelectTopQueries filter params", () => {
    const build = (filters) => client.buildSelectTopQueries({
      table: 'users', schema: 'public', filters, orderBy: [],
      limit: 100, offset: 0, version: { number: 160000 },
    })

    // Quick Filter passes the raw cell value, so it can be 0, false or ''
    it.each([0, false, ''])("binds a param for the falsy value %j", (value) => {
      const result = build([{ field: 'id', type: '=', value }])
      expect(result.query).toContain('"id" = $1')
      expect(result.params).toStrictEqual([value])
    })

    it("keeps params in line with placeholders around a falsy value", () => {
      const result = build([
        { field: 'a', type: '=', value: 0 },
        { op: 'AND', field: 'b', type: 'is', value: null },
        { op: 'AND', field: 'c', type: '=', value: 5 },
      ])
      expect(result.query).toContain('"a" = $1 AND "b" IS NULL AND "c" = $2')
      expect(result.params).toStrictEqual([0, 5])
    })
  })

  describe("buildSelectTopQueries selects", () => {
    const build = (selects) => client.buildSelectTopQueries({
      table: 'users', schema: 'public', selects, filters: [], orderBy: [],
      limit: 100, offset: 0, version: { number: 160000 }, inlineParams: true,
    }).query.replace(/\s+/g, ' ').trim()

    it("keeps * unquoted", () => {
      expect(build(['*'])).toBe('SELECT * FROM "public"."users" LIMIT 100 OFFSET 0')
    })

    it("quotes column names so mixed case and reserved words work", () => {
      expect(build(['id', 'UserName', 'order']))
        .toBe('SELECT "id", "UserName", "order" FROM "public"."users" LIMIT 100 OFFSET 0')
    })
  })

})
