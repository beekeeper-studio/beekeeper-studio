import { describe, it, expect } from "vitest";
import { splitQueries, removeQueryQuotes, extractParams, isTextSelected, deparameterizeQuery, convertParamsForReplacement } from "@/lib/db/sql_tools";

const testCases = {
  "select* from foo; select * from bar": 2,
  "select *; bananas": 2,
  "select * from foo;\n select * from bar": 2,
  "select ';;;;' as yes from [grapes]": 1,
  "select foo, bar, from table where bar like '%;';\n INSERT INTO table(foo, bar) VALUES(a,'b;')": 2,
  "select; select; select;": 3,
  "a;b;c;d;e;f;g": 7,
  "INSERT INTO\n table_name\n VALUES\n (value1,'value which contains semicolon ;;;;', value3); select * from foo": 2,
  "select * from wp_usermeta where meta_key='test' and meta_value <> ''; show processlist; select count(*) from wp_usermeta; show processlist;": 4
}

describe("Query Splitter", () => {
  it("should split SQL into the correct number of parts", () => {
    Object.keys(testCases).forEach(query => {
      const expected = testCases[query]
      const result = splitQueries(query)
      expect(result.length).toBe(expected)
    });
  })

  it("should not add a semi-colon to the end of the last query", () => {
    const expected = "select * from bar"
    const result = splitQueries(Object.keys(testCases)[0])
    expect(result[1].text).toBe(expected)
  })
})

describe("Query Splitter - comments", () => {
  // A statement is sent to the server with its own text, so comments that
  // precede it have to travel with it. SQL Server stores exactly what it
  // receives, and silently drops any comment the client trimmed off.
  const testCases = {
    "-- created by hand\nselect 1;": ["-- created by hand\nselect 1;"],
    "/* created by hand */\nselect 1": ["/* created by hand */\nselect 1"],
    "select 1;\n  -- second\nselect 2;": ["select 1;", "-- second\nselect 2;"],
    "select 1;\n\n/* second */\nselect 2": ["select 1;", "/* second */\nselect 2"],
    // Nothing to attach: the text is unchanged.
    "select * from foo; select * from bar": ["select * from foo;", "select * from bar"],
    "select 1; -- trailing only\n\nselect 2": ["select 1;", "-- trailing only\n\nselect 2"],
    // A stray empty statement means we can not tell which side the comment
    // belongs to, so leave the statement alone.
    "select 1;;\nselect 2": ["select 1;", "select 2"],
  }

  it("should keep leading comments on the statement", () => {
    Object.keys(testCases).forEach(query => {
      const result = splitQueries(query)
      expect(result.map(statement => statement.text)).toEqual(testCases[query])
    })
  })

  it("should keep the statement offsets pointing at its text", () => {
    const query = "-- created by hand\nselect 1;"
    const result = splitQueries(query)
    expect(result[0].start).toBe(0)
    expect(result[0].end).toBe(query.length - 1)
    expect(query.slice(result[0].start, result[0].end + 1)).toBe(result[0].text)
  })

  it("should keep '#' comments on MySQL", () => {
    const query = "# created by hand\nselect 1;"
    const result = splitQueries(query, "mysql")
    expect(result.map(statement => statement.text)).toEqual([
      "# created by hand\nselect 1;",
    ])
  })

  it("should handle a long run of whitespace between statements", () => {
    // The gap is whitespace followed by a stray ";", so it is not a comment run
    // and nothing is attached - but it must be rejected without backtracking.
    const query = `select 1;${" ".repeat(5000)};select 2;`
    const result = splitQueries(query)
    expect(result.map(statement => statement.text)).toEqual([
      "select 1;",
      "select 2;",
    ])
  })
})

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

describe("Text Selection", () => {
  function check({query, cursor}) {
    const [queryStart, queryEnd] = query;
    const [cursorStart, cursorEnd] = cursor;
    return expect(isTextSelected(queryStart, queryEnd, cursorStart, cursorEnd))
  }

  it("should check if text is selected", () => {
    check({
      query: [0, 120],
      cursor: [0, 120],
    }).toBe(true);

    check({
      query: [0, 120],
      cursor: [120, 0],
    }).toBe(true);

    check({
      query: [10, 120],
      cursor: [0, 120],
    }).toBe(true);

    check({
      query: [10, 120],
      cursor: [120, 0],
    }).toBe(true);

    check({
      query: [10, 110],
      cursor: [0, 120],
    }).toBe(true);

    check({
      query: [-10, 110],
      cursor: [0, 120],
    }).toBe(true);

    check({
      query: [-10, 110],
      cursor: [120, 0],
    }).toBe(true);

    check({
      query: [-10, 130],
      cursor: [0, 120],
    }).toBe(true);

    check({
      query: [10, 130],
      cursor: [0, 120],
    }).toBe(true);

    check({
      query: [130, 200],
      cursor: [0, 120],
    }).toBe(false);

    check({
      query: [0, 120],
      cursor: [130, 200],
    }).toBe(false);

    check({
      query: [10, 120],
      cursor: [0, 10],
    }).toBe(false);
  });
});

describe("convertParamsForReplacement", () => {
  // Callers always pass a string[] for positional (?) params and a Record keyed by
  // placeholder (e.g. { ':name': "'Alice'" }) for named/numbered params.

  it("should return the values array as-is for positional params", () => {
    const result = convertParamsForReplacement(['?', '?'], ["'Alice'", '25']);
    expect(result).toEqual(["'Alice'", '25']);
  });

  it("should strip the prefix from each record key for named params", () => {
    const result = convertParamsForReplacement([':name', ':age'], { ':name': "'Alice'", ':age': '25' });
    expect(result).toEqual({ name: "'Alice'", age: '25' });
  });

  it("should strip the prefix from each record key for numbered params", () => {
    // e.g. SQLite ?1/?2/?3, Postgres $1/$2/$3 — prefix stripped to get 1-based index key
    const result = convertParamsForReplacement(['$1', '$2', '$3'], { '$1': '5', '$2': "'Neo'", '$3': '0' });
    expect(result).toEqual({ '1': '5', '2': "'Neo'", '3': '0' });
  });

  it("should be unaffected by duplicate placeholders in the SQL — lookup is by key", () => {
    // sql-query-identifier returns one entry per occurrence; the Record has one key per
    // unique name so duplicates in the placeholder list don't shift any index.
    const placeholders = [':name', ':age', ':name', ':age', ':name'];
    const result = convertParamsForReplacement(placeholders, { ':name': "'Alice'", ':age': '25' });
    expect(result).toEqual({ name: "'Alice'", age: '25' });
  });

  it("should substitute a repeated named parameter correctly end-to-end", () => {
    const query = "SELECT * FROM users WHERE first_name = :name OR last_name = :name";
    const paramTypes = { named: [':'], positional: false, numbered: [], quoted: [] };
    const params = convertParamsForReplacement([':name', ':name'], { ':name': "'Alice'" });
    const result = deparameterizeQuery(query, 'sqlite', params, paramTypes);
    expect(result).not.toContain(':name');
    expect(result).toContain("'Alice'");
  });
});

describe("SQL Formatter", () => {
  it("should correctly format Postgres earthdistance operator <@>", () => {
    const originalQuery = "SELECT point(0, 0)<@>point(0,0);";
    const formatted = deparameterizeQuery(originalQuery, "postgresql", [], {});

    expect(formatted).toContain("<@>");
    expect(() => splitQueries(formatted, "psql")).not.toThrow();
  });

  it("should preserve the functionality of earthdistance operator after formatting", () => {
    const testQueries = [
      "SELECT point(0, 0)<@>point(0,0);",
      "SELECT point(1, 1) <@> point(2, 2);",
      "SELECT earth_distance(ll_to_earth(0, 0), ll_to_earth(0, 0));",
    ];

    testQueries.forEach(query => {
      const formatted = deparameterizeQuery(query, "postgresql", [], {});

      const hasOperator = formatted.includes("<@>") || formatted.includes("earth_distance");
      expect(hasOperator).toBe(true);

      expect(() => splitQueries(formatted, "psql")).not.toThrow();
    });
  });
});

describe("Postgres dollar-quoted function bodies", () => {
  // Regression for #4550: run-current-query (Ctrl+Shift+Enter) on a line inside
  // a CREATE FUNCTION ... $$ ... $$ must not merge the function with the next
  // statement. The $$ ... $$ body must be treated as part of the function.
  it("splits a $$-quoted function and the following statement separately", () => {
    const sql = [
      "create table test_table (test_id int);",
      "insert into test_table select * from generate_series(1, 10);",
      "",
      "create or replace function getTest(int) returns setof test_table as $$",
      "  select * from test_table where test_id in ($1);",
      "$$ language sql;",
      "",
      "select * from getTest(1);",
    ].join("\n");
    const result = splitQueries(sql, "psql");
    expect(result.length).toBe(4);
    // The trailing statement must be the standalone SELECT, not glued to the function:
    expect(result[3].text).toMatch(/select \* from getTest\(1\)/);
    // And the function statement must end at the $$ ... language sql; line,
    // not swallow the trailing select:
    expect(result[2].text).toMatch(/\$\$ language sql;/);
  });
});
