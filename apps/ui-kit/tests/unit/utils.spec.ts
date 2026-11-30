import { removeQueryQuotes, safelyIdentify, splitRedisCommands } from "../../lib/utils/sql";
import { withLeadingComments } from "../../lib/sql/statement-text";

const unquoteTestCases = {
  "SELECT * FROM foo;": `SELECT * FROM foo;`,
  "\"SELECT * FROM foo;\"": `SELECT * FROM foo;`,
  "\"this is not a query\"": `"this is not a query"`,
  "'this is not a query'": `'this is not a query'`,
  "`this is not a query`": '`this is not a query`',
  "\"select foo, bar from baz where bar like '%;';\"": `select foo, bar from baz where bar like '%;';`,
  "'select foo, bar from baz where bar like '%;';'": `select foo, bar from baz where bar like '%;';`,
  "`select foo, bar from baz where bar like '%;';`": `select foo, bar from baz where bar like '%;';`,
  "\n\n\"SELECT * FROM foo;\"": `SELECT * FROM foo;`,
  "\n\n'SELECT * FROM foo;'": `SELECT * FROM foo;`,
  "\n\n`SELECT * FROM foo;`": `SELECT * FROM foo;`,
  "\"SELECT * FROM foo;\"\n\n\n     ": `SELECT * FROM foo;`,
  "'SELECT * FROM foo;'\n\n\n     ": `SELECT * FROM foo;`,
  "`SELECT * FROM foo;`\n\n\n     ": `SELECT * FROM foo;`,
  "\n\n\n\n\"SELECT * FROM bar;\"\n\n\n\n    ": `SELECT * FROM bar;`,
  "\n\n\n\n'SELECT * FROM bar;'\n\n\n\n    ": `SELECT * FROM bar;`,
  "\n\n\n\n`SELECT * FROM bar;`\n\n\n\n    ": `SELECT * FROM bar;`,
}

describe("Query Unquoter", () => {
  it("should unquote queries that are quoted, and leave the others", () => {
    Object.keys(unquoteTestCases).forEach(possibleQuery => {
      const expected = unquoteTestCases[possibleQuery];
      const result = removeQueryQuotes(possibleQuery, "generic");
      expect(result).toBe(expected);
    })
  })
})

describe("splitRedisCommands", () => {
  it("returns one command per line, skipping blank and comment lines", () => {
    const text = "# users\r\n\r\n  GET user:1:name  \r\nGET user:2:name\n\n";

    const commands = splitRedisCommands(text);

    expect(commands.map((c) => c.text)).toEqual([
      "GET user:1:name",
      "GET user:2:name",
    ]);
    for (const command of commands) {
      expect(text.slice(command.start, command.end + 1)).toBe(command.text);
    }
  })

  it("returns nothing for an empty script", () => {
    expect(splitRedisCommands("  \n# only a comment\n")).toEqual([]);
  })
})

describe("safelyIdentify", () => {
  // Comments before a statement are part of the text that gets executed: the
  // server only keeps what it is sent.
  const testCases = [
    ["-- created by hand\nselect 1;", ["-- created by hand\nselect 1;"]],
    ["/* created by hand */\nselect 1", ["/* created by hand */\nselect 1"]],
    ["select 1;\n  -- second\nselect 2;", ["select 1;", "-- second\nselect 2;"]],
    ["select 1;;\nselect 2", ["select 1;", "select 2"]],
  ]

  for (const [query, expected] of testCases) {
    it(`keeps the leading comments of ${JSON.stringify(query)}`, () => {
      const { queries, error } = safelyIdentify(query, { dialect: "mssql" })
      expect(error).toBeNull()
      expect(queries.map((statement) => statement.text)).toEqual(expected)
      for (const statement of queries) {
        expect(query.slice(statement.start, statement.end + 1)).toBe(statement.text)
      }
    })
  }
})

describe("withLeadingComments", () => {
  const query = "#note\nselect 1"
  const statement = {
    start: 6,
    end: 13,
    text: "select 1",
    type: "UNKNOWN" as const,
    executionType: "UNKNOWN" as const,
    parameters: [],
    tables: [],
    columns: [],
  }

  it("treats '#' as a line comment on MySQL", () => {
    const [result] = withLeadingComments(query, [statement], "mysql")
    expect(result.text).toBe(query)
    expect(result.start).toBe(0)
  })

  it("leaves '#' alone on other dialects", () => {
    const [result] = withLeadingComments(query, [statement], "mssql")
    expect(result).toEqual(statement)
  })

  it("keeps block comments on any dialect", () => {
    const text = "/* note */\nselect 1"
    const [result] = withLeadingComments(
      text,
      [{ ...statement, start: 11, end: text.length - 1 }],
      "mssql"
    )
    expect(result.text).toBe(text)
  })
})
