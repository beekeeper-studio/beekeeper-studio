import { describe, it, expect } from "vitest"
import knex from "knex"
import { SqlGenerator } from "@shared/lib/sql/SqlGenerator"
import { safelyIdentify } from "@/lib/db/sql_tools"
import { Dialect, Schema } from "@shared/lib/dialects/models"
import Client_Oracledb from "@shared/lib/knex-oracledb"

const connection = { dbConfig: {}, dbName: "BEEKEEPER" } as any

// Default New Table columns: autoincrement primary key plus created_at.
function defaultTable(name = "QA_NEW", schema?: string): Schema {
  return {
    name,
    schema,
    columns: [
      { columnName: "id", dataType: "autoincrement", primaryKey: true, nullable: false },
      { columnName: "created_at", dataType: "varchar(255)", nullable: false },
    ],
  }
}

function build(dialect: Dialect, schema: Schema) {
  return new SqlGenerator(dialect, connection).buildSql(schema)
}

// Order checks must not see indexOf's -1. A missing left-hand string is -1,
// and -1 is less than every found index, so the assertion would pass.
function mustIndex(sql: string, needle: string): number {
  expect(sql).toContain(needle)
  return sql.indexOf(needle)
}

describe("SqlGenerator", () => {
  describe("starrocks", () => {
    const generator = () => new SqlGenerator('starrocks', { dbConfig: {}, dbName: 'qa' } as any)

    it("should build a table with a table-level primary key and no unsigned or alter", () => {
      const sql = generator().buildSql({
        name: 't',
        columns: [
          { columnName: 'id', dataType: 'autoincrement', primaryKey: true, nullable: false },
          { columnName: 'created_at', dataType: 'varchar(255)', nullable: false },
        ],
      } as any)
      expect(sql).toBe(
        "create table `t` (`id` bigint not null auto_increment, `created_at` varchar(255) not null) primary key (`id`)"
      )
    })

    it("should build a table without a primary key", () => {
      const sql = generator().buildSql({
        name: 'imp',
        columns: [{ columnName: 'a', dataType: 'varchar(255)', nullable: true }],
      } as any)
      expect(sql).toBe("create table `imp` (`a` varchar(255) null)")
    })
  })

  describe("oracle autoincrement table creation", () => {
    it("creates the primary key before the sequence lookup that builds the trigger", () => {
      const sql = build("oracle", defaultTable("QA_NEW", "BEEKEEPER"))
      const { queries, error } = safelyIdentify(sql, { dialect: "oracle" })

      expect(error).toBeNull()
      const texts = queries.map((query) => query.text.trim().replace(/;$/, ""))
      expect(texts).toHaveLength(3)

      expect(texts[0]).toMatch(/^create table "BEEKEEPER"\."QA_NEW"/i)
      expect(texts[0]).toContain('"id" integer not null')
      expect(texts[0]).toContain('"created_at" varchar(255) not null')
      expect(texts[0]).not.toMatch(/primary key/i)

      expect(texts[1]).toBe(
        'alter table "BEEKEEPER"."QA_NEW" add constraint "QA_NEW_pkey" primary key ("id")'
      )

      const block = texts[2]
      expect(block.startsWith("DECLARE")).toBe(true)
      expect(block).toContain('CREATE SEQUENCE "BEEKEEPER"."qa_new_seq"')
      expect(block).toContain("SELECT cols.column_name INTO PK_NAME")
      expect(block).toContain("cons.owner = 'BEEKEEPER'")
      expect(block).toContain("cols.table_name = 'QA_NEW'")
      expect(block).toContain('create or replace trigger "BEEKEEPER"."qa_new_autoinc_trg"')
      expect(mustIndex(block, "CREATE SEQUENCE")).toBeLessThan(mustIndex(block, "SELECT cols.column_name INTO PK_NAME"))
      expect(mustIndex(block, "SELECT cols.column_name INTO PK_NAME")).toBeLessThan(
        mustIndex(block, "create or replace trigger")
      )

      expect(mustIndex(sql, "add constraint")).toBeLessThan(mustIndex(sql, "DECLARE"))
      expect(mustIndex(sql, "CREATE SEQUENCE")).toBeLessThan(mustIndex(sql, "create or replace trigger"))
    })

    it("matches the single-column autoincrement statement order used by the integration suite", () => {
      const sql = build("oracle", {
        name: "test_table",
        columns: [
          { columnName: "id", dataType: "autoincrement", primaryKey: true, nullable: false },
        ],
      })
      const compact = (value: string) => value.replace(/\s+/g, " ").trim()
      const expected = `create table "test_table" ("id" integer not null); alter table "test_table" add constraint "test_table_pkey" primary key ("id"); DECLARE PK_NAME VARCHAR(200); BEGIN  EXECUTE IMMEDIATE ('CREATE SEQUENCE "test_table_seq"'); SELECT cols.column_name INTO PK_NAME  FROM all_constraints cons, all_cons_columns cols  WHERE cons.constraint_type = 'P'  AND cons.constraint_name = cols.constraint_name  AND cons.owner = cols.owner  AND cols.table_name = 'test_table';  execute immediate ('create or replace trigger "test_table_autoinc_trg"  BEFORE INSERT on "test_table"  for each row  declare  checking number := 1;  begin    if (:new."' || PK_NAME || '" is null) then      while checking >= 1 loop        select "test_table_seq".nextval into :new."' || PK_NAME || '" from dual;        select count("' || PK_NAME || '") into checking from "test_table"        where "' || PK_NAME || '" = :new."' || PK_NAME || '";      end loop;    end if;  end;'); END;`
      expect(compact(sql)).toBe(compact(expected))
    })

    it("does not swallow a failed primary-key lookup", () => {
      const sql = build("oracle", defaultTable())
      const blockStart = mustIndex(sql, "DECLARE")
      const block = sql.slice(blockStart)
      expect(block).toContain("SELECT cols.column_name INTO PK_NAME")
      expect(block).not.toMatch(/NO_DATA_FOUND/i)
      expect(block).not.toMatch(/sqlcode\s*!=\s*-1403/)
      expect(block).not.toMatch(/exception/i)
    })

    it.each(["increments", "bigIncrements"] as const)(
      "emits the primary key before the sequence trigger for table.%s",
      (columnMethod) => {
        const create = (client: unknown) => knex({ client: client as never }).schema.createTable("items", (table) => {
          table.primary(["id"])
          if (columnMethod === "increments") {
            table.increments("id")
          } else {
            table.bigIncrements("id")
          }
        }).toString()

        const sql = create(Client_Oracledb)
        const columnSql = columnMethod === "increments"
          ? '"id" integer not null'
          : '"id" number(20, 0) not null'
        const constraint = 'alter table "items" add constraint "items_pkey" primary key ("id")'
        const createEnd = mustIndex(sql, ";")

        expect(sql.slice(0, createEnd)).toContain(columnSql)
        expect(sql.slice(0, createEnd).toLowerCase()).not.toContain("primary key")
        expect(mustIndex(sql, constraint)).toBeGreaterThan(createEnd)
        expect(mustIndex(sql, constraint)).toBeLessThan(mustIndex(sql, "DECLARE"))
        expect(mustIndex(sql, "DECLARE")).toBeLessThan(mustIndex(sql, "CREATE SEQUENCE"))
        expect(mustIndex(sql, "CREATE SEQUENCE")).toBeLessThan(mustIndex(sql.toLowerCase(), "create or replace trigger"))

        const stock = create("oracledb")
        expect(mustIndex(stock, "DECLARE")).toBeLessThan(mustIndex(stock, constraint))
      }
    )

    it("keeps Knex statement order when the table has no increments column", () => {
      const ordinaryTable = (client: unknown) => knex({ client: client as never }).schema.createTable("orders", (table) => {
        table.integer("id").notNullable().comment("pk")
        table.integer("customer_id").notNullable()
        table.string("email").notNullable().unique()
        table.index(["customer_id"], "orders_customer_id_index")
        table.primary(["id"])
        table.foreign("customer_id").references("id").inTable("customers")
        table.comment("orders table")
      }).toString()

      const compact = (value: string) => value.replace(/\s+/g, " ").trim()
      const stock = ordinaryTable("oracledb")
      const ours = ordinaryTable(Client_Oracledb)
      expect(compact(ours)).toBe(compact(stock))

      const lower = ours.toLowerCase()
      const createTable = mustIndex(lower, "create table")
      const commentOnTable = mustIndex(lower, "comment on table")
      const commentOnColumn = mustIndex(lower, "comment on column")
      const unique = mustIndex(lower, " unique ")
      const index = mustIndex(lower, "create index")
      const primary = mustIndex(lower, "primary key")
      const foreignKey = mustIndex(lower, "foreign key")
      expect(createTable).toBe(0)
      expect(commentOnTable).toBeGreaterThan(createTable)
      expect(commentOnColumn).toBeGreaterThan(commentOnTable)
      expect(unique).toBeGreaterThan(commentOnColumn)
      expect(index).toBeGreaterThan(unique)
      expect(primary).toBeGreaterThan(index)
      expect(foreignKey).toBeGreaterThan(primary)
      expect(ours).not.toContain("CREATE SEQUENCE")
    })

    it("still adds a primary key and no sequence when the key is not autoincrement", () => {
      const sql = build("oracle", {
        name: "QA_NEW",
        schema: "BEEKEEPER",
        columns: [
          { columnName: "id", dataType: "integer", primaryKey: true, nullable: false },
          { columnName: "created_at", dataType: "varchar(255)", nullable: false },
        ],
      })
      expect(sql).not.toContain("CREATE SEQUENCE")
      expect(sql).not.toContain("PK_NAME")
      expect(sql).toContain(
        'alter table "BEEKEEPER"."QA_NEW" add constraint "QA_NEW_pkey" primary key ("id")'
      )
    })

    it.each(["postgresql", "mysql", "sqlite"] as const)(
      "leaves %s autoincrement SQL free of the oracle sequence trigger",
      (dialect) => {
        const sql = build(dialect, defaultTable())
        expect(sql).not.toContain("CREATE SEQUENCE")
        expect(sql).not.toContain("PK_NAME")
        expect(sql.toLowerCase()).toContain("primary key")
      }
    )
  })
})
