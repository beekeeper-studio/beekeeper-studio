import { describe, it, expect, beforeEach } from "vitest";
import { testOnly, MysqlClient } from '@/lib/db/clients/mysql'
import { parseIndexColumn } from '@/common/utils'
import { MySqlChangeBuilder } from "@shared/lib/sql/change_builder/MysqlChangeBuilder"


describe("MySQL UNIT tests (no connection required)", () => {
  it("should pass a canary test", () => {
    expect(1).toBe(1)
  })

  it("should update every changed column of a row in one statement", async () => {
    const client = Object.create(MysqlClient.prototype)
    const executed = []
    client.wrapIdentifier = (value) => `\`${value}\``
    client.driverExecuteSingle = async (query, options) => {
      executed.push({ query: query.replace(/\s+/g, " ").trim(), params: options.params })
      return { rows: query.startsWith('select') ? [{ id: 1 }] : [] }
    }

    await client.updateValues([
      { table: 'users', column: 'name', value: 'ada', primaryKeys: [{ column: 'id', value: 1 }] },
      { table: 'users', column: 'admin', value: "b'00000001'", columnType: 'bit(8)', primaryKeys: [{ column: 'id', value: 1 }] },
      { table: 'users', column: 'name', value: 'grace', primaryKeys: [{ column: 'id', value: 2 }] },
    ], null)

    const updates = executed.filter(({ query }) => query.startsWith('UPDATE'))
    expect(updates.map(({ query }) => query)).toEqual([
      'UPDATE `users` SET `name` = ?, `admin` = ? WHERE `id` = ?',
      'UPDATE `users` SET `name` = ? WHERE `id` = ?',
    ])
    expect(updates.map(({ params }) => params)).toEqual([['ada', 1, 1], ['grace', 2]])
  })

  it("should keep results aligned with the updates it was given", async () => {
    const client = Object.create(MysqlClient.prototype)
    const executed = []
    const row = { id: 1, name: 'ada', email: 'ada@example.com' }
    client.wrapIdentifier = (value) => `\`${value}\``
    client.driverExecuteSingle = async (query, options) => {
      executed.push({ query: query.replace(/\s+/g, " ").trim(), params: options.params })
      return { rows: query.startsWith('select') ? [row] : [] }
    }

    const results = await client.updateValues([
      { table: 'users', column: 'name', value: 'ada', primaryKeys: [{ column: 'id', value: 1 }] },
      { table: 'users', column: 'email', value: 'ada@example.com', primaryKeys: [{ column: 'id', value: 1 }] },
    ], null)

    expect(executed.filter(({ query }) => query.startsWith('select'))).toHaveLength(1)
    expect(results).toHaveLength(2)
    expect(results[0]).toEqual(row)
    expect(results[1]).toEqual(row)
  })

  it("should leave a cleared bit(1) column as NULL", async () => {
    const client = Object.create(MysqlClient.prototype)
    const executed = []
    client.wrapIdentifier = (value) => `\`${value}\``
    client.driverExecuteSingle = async (query, options) => {
      executed.push({ query: query.replace(/\s+/g, " ").trim(), params: options.params })
      return { rows: query.startsWith('select') ? [{ id: 1 }] : [] }
    }

    await client.updateValues([
      { table: 'users', column: 'onebit', value: null, columnType: 'bit(1)', primaryKeys: [{ column: 'id', value: 1 }] },
    ], null)

    const [update] = executed.filter(({ query }) => query.startsWith('UPDATE'))
    expect(update.params).toEqual([null, 1])
  })

  it("should qualify the table when the update carries a schema", async () => {
    const client = Object.create(MysqlClient.prototype)
    const executed = []
    client.wrapIdentifier = (value) => `\`${value}\``
    client.driverExecuteSingle = async (query) => {
      executed.push(query.replace(/\s+/g, " ").trim())
      return { rows: query.startsWith('select') ? [{ id: 1 }] : [] }
    }

    await client.updateValues([
      { table: 'users', schema: 'shop', column: 'name', value: 'ada', primaryKeys: [{ column: 'id', value: 1 }] },
    ], null)

    expect(executed).toEqual([
      'UPDATE `shop`.`users` SET `name` = ? WHERE `id` = ?',
      'select * from `shop`.`users` where `id` = ?',
    ])
  })

  it("should write the last value of a column once, with its own type", async () => {
    const client = Object.create(MysqlClient.prototype)
    const executed = []
    client.wrapIdentifier = (value) => `\`${value}\``
    client.driverExecuteSingle = async (query, options) => {
      executed.push({ query: query.replace(/\s+/g, " ").trim(), params: options.params })
      return { rows: query.startsWith('select') ? [{ id: 1 }] : [] }
    }

    await client.updateValues([
      { table: 'users', column: 'flags', value: "b'00000001'", columnType: 'bit(8)', primaryKeys: [{ column: 'id', value: 1 }] },
      { table: 'users', column: 'flags', value: "b'00000100'", columnType: 'bit(8)', primaryKeys: [{ column: 'id', value: 1 }] },
    ], null)

    const updates = executed.filter(({ query }) => query.startsWith('UPDATE'))
    expect(updates).toHaveLength(1)
    expect(updates[0].query).toBe('UPDATE `users` SET `flags` = ? WHERE `id` = ?')
    expect(updates[0].params).toEqual([4, 1])
  })

  it("should keep a cleared bit(1) cell NULL and accept an uppercase bit literal", async () => {
    const client = Object.create(MysqlClient.prototype)
    const executed = []
    client.wrapIdentifier = (value) => `\`${value}\``
    client.driverExecuteSingle = async (query, options) => {
      executed.push({ query, params: options.params })
      return { rows: [{ id: 1 }] }
    }

    await client.updateValues([
      { table: 'users', column: 'onebit', value: '', columnType: 'bit(1)', primaryKeys: [{ column: 'id', value: 1 }] },
      { table: 'users', column: 'flags', value: " B'00000100' ", columnType: 'bit(8)', primaryKeys: [{ column: 'id', value: 1 }] },
    ], null)

    const [update] = executed.filter(({ query }) => query.startsWith('UPDATE'))
    expect(update.params).toEqual([null, 4, 1])
  })

  it("should write 0 for a cleared NOT NULL bit(1) column", async () => {
    const client = Object.create(MysqlClient.prototype)
    const executed = []
    client.wrapIdentifier = (value) => `\`${value}\``
    client.driverExecuteSingle = async (query, options) => {
      executed.push({ query, params: options.params })
      return { rows: query.startsWith('select') ? [{ id: 1 }] : [] }
    }

    await client.updateValues([
      {
        table: 'users',
        column: 'admin',
        value: '',
        columnType: 'bit(1)',
        columnObject: { nullable: false },
        primaryKeys: [{ column: 'id', value: 1 }],
      },
    ], null)

    const [update] = executed.filter(({ query }) => query.startsWith('UPDATE'))
    expect(update.params).toEqual([0, 1])
  })

  it("should recognise an upper case bit column type", async () => {
    const client = Object.create(MysqlClient.prototype)
    const executed = []
    client.wrapIdentifier = (value) => `\`${value}\``
    client.driverExecuteSingle = async (query, options) => {
      executed.push({ query, params: options.params })
      return { rows: query.startsWith('select') ? [{ id: 1 }] : [] }
    }

    await client.updateValues([
      { table: 'users', column: 'flags', value: "b'00000100'", columnType: 'BIT(8)', primaryKeys: [{ column: 'id', value: 1 }] },
    ], null)

    const [update] = executed.filter(({ query }) => query.startsWith('UPDATE'))
    expect(update.params).toEqual([4, 1])
  })

  it("should keep a bit(64) value exact instead of rounding it through a double", async () => {
    const client = Object.create(MysqlClient.prototype)
    const executed = []
    client.wrapIdentifier = (value) => `\`${value}\``
    client.driverExecuteSingle = async (query, options) => {
      executed.push({ query, params: options.params })
      return { rows: [{ id: 1 }] }
    }

    await client.updateValues([
      { table: 'users', column: 'flags', value: `b'${'1'.repeat(64)}'`, columnType: 'bit(64)', primaryKeys: [{ column: 'id', value: 1 }] },
    ], null)

    const [update] = executed.filter(({ query }) => query.startsWith('UPDATE'))
    expect(update.params).toEqual(['18446744073709551615', 1])
  })

  it("should reject a bit value it cannot parse instead of sending NaN", async () => {
    const client = Object.create(MysqlClient.prototype)
    client.wrapIdentifier = (value) => `\`${value}\``
    client.driverExecuteSingle = async () => ({ rows: [] })

    await expect(client.updateValues([
      { table: 'users', column: 'flags', value: 'not-a-binary-string', columnType: 'bit(8)', primaryKeys: [{ column: 'id', value: 1 }] },
    ], null)).rejects.toThrow(/Invalid (bit )?value for users\.flags/)
  })

  it("should parse empty fields", () => {
    const expected = []
    const result = testOnly.parseFields(undefined, false)
    expect(result).toMatchObject(expected)
    expect(testOnly.parseFields(undefined, true)).toMatchObject(expected)
  })

  it("should parse object fields", () => {
    const expected = [{ id: 'name', name: 'name'}]
    const result = testOnly.parseFields([{name: 'name'}])
    expect(result).toMatchObject(expected)
  })

  it("should parse index column for alter index", () => {
    const samples = {
      "title": { name: 'title', order: 'ASC', prefix: null },
      "title DESC": { name: 'title', order: 'DESC', prefix: null },
      "title(10) DESC": { name: 'title', order: 'DESC', prefix: 10 },
      "title (10) DESC": { name: 'title', order: 'DESC', prefix: 10 },
      // "desc(5)": { name: 'desc(5)', order: 'ASC', prefix: null },
      // "desc(5)(5)": { name: 'desc(5)', order: 'ASC', prefix: '5' },
      // "desc(5) (5)": { name: 'desc(5)', order: 'ASC', prefix: '5' },
    }
    for (const [input, output] of Object.entries(samples)) {
      expect(parseIndexColumn(input)).toMatchObject(output)
    }
  })

  describe("parseEnumValues", () => {
    it("parses a simple enum definition", () => {
      expect(testOnly.parseEnumValues("enum('a','b','c')")).toEqual(['a', 'b', 'c'])
    })

    it("is case-insensitive on the ENUM keyword", () => {
      expect(testOnly.parseEnumValues("ENUM('x','y')")).toEqual(['x', 'y'])
    })

    it("keeps commas that appear inside values", () => {
      expect(testOnly.parseEnumValues("enum('a,b','c')")).toEqual(['a,b', 'c'])
    })

    it("unescapes doubled single quotes", () => {
      expect(testOnly.parseEnumValues("enum('o''clock','noon')")).toEqual(["o'clock", 'noon'])
    })

    it("handles a single value", () => {
      expect(testOnly.parseEnumValues("enum('only')")).toEqual(['only'])
    })

    it("returns undefined for non-enum types", () => {
      expect(testOnly.parseEnumValues("varchar(20)")).toBeUndefined()
      expect(testOnly.parseEnumValues("int")).toBeUndefined()
      expect(testOnly.parseEnumValues("set('x','y')")).toBeUndefined()
      expect(testOnly.parseEnumValues(undefined)).toBeUndefined()
      expect(testOnly.parseEnumValues(null)).toBeUndefined()
    })
  })

  // BUG: parseIndexColumn checks `str.endsWith('DESC')` to detect descending
  // order, but with no preceding-whitespace requirement any column name that
  // happens to end in the literal characters 'DESC' (e.g. 'FOODESC',
  // 'PRODDESC', or just 'DESC' as a column name) gets the order silently
  // flipped to DESC even when the user picked the plain ASC option.
  it("should not flip ASC to DESC for column names that end in 'DESC'", () => {
    expect(parseIndexColumn('FOODESC')).toMatchObject({
      name: 'FOODESC', order: 'ASC', prefix: null,
    })
    expect(parseIndexColumn('DESC')).toMatchObject({
      name: 'DESC', order: 'ASC', prefix: null,
    })
  })
})

describe("MysqlChangeBuilder", () => {
  let builder
  beforeEach(() => {
    builder = new MySqlChangeBuilder('beans', [])
  })

  it("test", (() => {
    const initArr = [
      {columnName: 'a', dataType: 'something'},
      {columnName: 'b', dataType: 'something'},
      {columnName: 'c', dataType: 'something'},
      {columnName: 'd', dataType: 'something'},
      {columnName: 'e', dataType: 'something'},
      {columnName: 'f', dataType: 'something'},
      {columnName: 'g', dataType: 'something'},
      {columnName: 'h', dataType: 'something'},
      {columnName: 'i', dataType: 'something'}
    ]

    const updatedArr = [
      {columnName: 'd', dataType: 'something'},
      {columnName: 'b', dataType: 'something'},
      {columnName: 'c', dataType: 'something'},
      {columnName: 'a', dataType: 'something'},
      {columnName: 'f', dataType: 'something'},
      {columnName: 'e', dataType: 'something'},
      {columnName: 'h', dataType: 'something'},
      {columnName: 'g', dataType: 'something'},
      {columnName: 'i', dataType: 'something'}
    ]

    const updatedArrStuff = [
      'MODIFY `d` something FIRST',
      'MODIFY `a` something AFTER `c`',
      'MODIFY `f` something AFTER `a`',
      'MODIFY `e` something AFTER `f`',
      'MODIFY `h` something AFTER `e`',
      'MODIFY `g` something AFTER `h`'
    ]

    expect(builder.reorderColumns(initArr, updatedArr)).toEqual(`ALTER TABLE \`beans\` ${updatedArrStuff.join(',')};`)
  }))

  describe("ddl() CHARACTER SET / COLLATE handling (issue #4082)", () => {
    const existingVarchar = {
      columnName: 'my_field',
      dataType: 'varchar(4)',
      nullable: true,
      characterSet: 'utf8mb4',
      collation: 'utf8mb4_general_ci',
    }

    it("does not emit CHARACTER SET or COLLATE when changing varchar to INT", () => {
      const updated = { ...existingVarchar, dataType: 'INT UNSIGNED' }
      const result = builder.ddl(existingVarchar, updated)
      expect(result).toContain('MODIFY `my_field` INT UNSIGNED')
      expect(result).not.toContain('CHARACTER SET')
      expect(result).not.toContain('COLLATE')
    })

    it("retains CHARACTER SET and COLLATE when changing varchar(4) to varchar(100)", () => {
      const updated = { ...existingVarchar, dataType: 'varchar(100)' }
      const result = builder.ddl(existingVarchar, updated)
      expect(result).toContain('CHARACTER SET utf8mb4')
      expect(result).toContain('COLLATE utf8mb4_general_ci')
    })

    it.each([
      ['DATETIME'],
      ['DECIMAL(10,2)'],
      ['JSON'],
      ['BLOB'],
      ['BIGINT'],
      ['DATE'],
      ['VARBINARY(255)'],
    ])("does not emit CHARACTER SET or COLLATE when changing varchar to %s", (dataType) => {
      const updated = { ...existingVarchar, dataType }
      const result = builder.ddl(existingVarchar, updated)
      expect(result).not.toContain('CHARACTER SET')
      expect(result).not.toContain('COLLATE')
    })

    it.each([
      ['TEXT'],
      ['MEDIUMTEXT'],
      ['LONGTEXT'],
      ['TINYTEXT'],
      ["ENUM('a','b')"],
      ["SET('a','b')"],
      ['CHAR(10)'],
    ])("retains CHARACTER SET and COLLATE when changing varchar to %s", (dataType) => {
      const updated = { ...existingVarchar, dataType }
      const result = builder.ddl(existingVarchar, updated)
      expect(result).toContain('CHARACTER SET utf8mb4')
      expect(result).toContain('COLLATE utf8mb4_general_ci')
    })

    it("emits no charset clauses when the existing column has none, regardless of new type", () => {
      const existing = {
        columnName: 'my_field',
        dataType: 'varchar(4)',
        nullable: true,
      }
      const updated = { ...existing, dataType: 'varchar(100)' }
      const result = builder.ddl(existing, updated)
      expect(result).not.toContain('CHARACTER SET')
      expect(result).not.toContain('COLLATE')
    })
  })
})
