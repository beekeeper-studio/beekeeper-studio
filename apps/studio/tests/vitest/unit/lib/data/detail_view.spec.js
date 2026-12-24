import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import {
  deepFilterObjectProps,
  findKeyPosition,
  findValueInfo,
  eachPath,
  getPaths,
  binaryBufferOf,
  parseRowDataForJsonViewer
} from "@/lib/data/jsonViewer";

const jsonStr = fs.readFileSync(
  path.resolve(__dirname, "./sample.json"),
  "utf8"
);

describe("Detail View", () => {
  it("should locate a key property in a JSON text", () => {
    expect(findKeyPosition(jsonStr, ["customer_id"])).toBe(56);
    expect(findKeyPosition(jsonStr, ["inventory_id", "film_id", "original_language_id"])).toBe(15);
    expect(findKeyPosition(jsonStr, ["inventory_id", "store_id", "manager_staff_id", "address_id"])).toBe(33);
    expect(findKeyPosition(jsonStr, ["inventory_id", "store_id", "manager_staff_id", "store_id"])).toBe(35);
    expect(findKeyPosition(jsonStr, ["inventory_id", "store_id", "address_id", "city_id"])).toBe(47);
    expect(findKeyPosition(jsonStr, ["staff_id", "address_id"])).toBe(62);
    expect(findKeyPosition(jsonStr, ["staff_id", "store_id"])).toBe(64);
  });

  it("should locate keys that contain regex metacharacters", () => {
    // Regression: the key was interpolated into a RegExp unescaped, so a
    // key like "a.b" (the "." matched any char) could resolve to a
    // different sibling line. Dotted/domain-style keys are common in JSON
    // payloads (URLs, config, hostnames).
    const dotted = JSON.stringify({ axb: 1, "a.b": 2 }, null, 2);
    const dottedLines = dotted.split("\n");
    const dottedPos = findKeyPosition(dotted, ["a.b"]);
    expect(dottedPos).toBe(dottedLines.findIndex((l) => l.includes('"a.b"')));
    expect(dottedLines[dottedPos]).toContain('"a.b"');

    // Nested dotted key
    const nested = JSON.stringify(
      { config: { "api.example.com": { port: 8080 } } },
      null,
      2
    );
    const nestedPos = findKeyPosition(nested, ["config", "api.example.com"]);
    expect(nested.split("\n")[nestedPos]).toContain("api.example.com");

    // "+" is a regex quantifier — must match the literal key, not "aa+b"
    const plus = JSON.stringify({ ab: 1, "a+b": 2 }, null, 2);
    const plusPos = findKeyPosition(plus, ["a+b"]);
    expect(plus.split("\n")[plusPos]).toContain('"a+b"');
  });

  it("should find a value info in a line of JSON text", () => {
    const lines = jsonStr.split("\n");
    expect(findValueInfo(lines[15])).toStrictEqual({
      from: 30,
      to: 34,
      value: "null",
    })
  })

  it("should filter a JSON object", () => {
    const obj = JSON.parse(jsonStr);
    const filtered = deepFilterObjectProps(obj, "address");
    expect(filtered).toStrictEqual({
      inventory_id: {
        store_id: {
          address_id: {
            address: "47 MySakila Drive",
            address2: null,
            address_id: 1,
            city_id: 300,
            district: " ",
            last_update: "2006-02-15 04:45:30",
            phone: " ",
            postal_code: null,
          },
          manager_staff_id: {
            address_id: 3,
          },
        },
      },
      staff_id: {
        address_id: 3,
      },
    })
  })

  it("should filter case-insensitively", () => {
    const obj = {
      MyKey: "value1",
      anotherKey: "value2",
      UPPER_CASE: "value3",
    };

    // Searching lowercase should find uppercase keys
    const filtered1 = deepFilterObjectProps(obj, "mykey");
    expect(filtered1).toStrictEqual({ MyKey: "value1" });

    // Searching uppercase should find lowercase keys
    const filtered2 = deepFilterObjectProps(obj, "ANOTHERKEY");
    expect(filtered2).toStrictEqual({ anotherKey: "value2" });

    // Mixed case search
    const filtered3 = deepFilterObjectProps(obj, "upper_case");
    expect(filtered3).toStrictEqual({ UPPER_CASE: "value3" });
  })

  it("should keep objects with numeric keys as objects when filtering", () => {
    const obj = {
      doc: {
        1: { total: 5, note: "first" },
        2: { total: 7, note: "second" },
        label: "totals by id",
      },
    };

    expect(deepFilterObjectProps(obj, "total")).toStrictEqual({
      doc: { 1: { total: 5 }, 2: { total: 7 } },
    });
    // Numeric and text keys matching together
    expect(deepFilterObjectProps(obj, "/total|label/")).toStrictEqual({
      doc: { 1: { total: 5 }, 2: { total: 7 }, label: "totals by id" },
    });
  })

  it("should not pad large numeric keys when filtering", () => {
    const obj = { doc: { 5000000: { total: 1, note: "x" } } };
    expect(JSON.stringify(deepFilterObjectProps(obj, "total")))
      .toBe('{"doc":{"5000000":{"total":1}}}');
  })

  it("should filter nested keys that contain dots", () => {
    const obj = { doc: { "a.b": { total: 1, note: "x" }, a: { b: { note: "y" } } } };
    expect(deepFilterObjectProps(obj, "total")).toStrictEqual({
      doc: { "a.b": { total: 1 } },
    });
  })

  it("should keep arrays whole when filtering", () => {
    const obj = { doc: { totals: [{ a: 1 }, { b: 2 }], other: [1] } };
    expect(deepFilterObjectProps(obj, "total")).toStrictEqual({
      doc: { totals: [{ a: 1 }, { b: 2 }] },
    });
  })

  it("should return an empty object when nothing matches the filter", () => {
    expect(deepFilterObjectProps({ doc: { 1: { total: 5 } } }, "nope")).toStrictEqual({});
  })

  it("should recursively iterate through a JSON object", () => {
    const obj = {
      a: 0,
      b: {
        c: 1,
        d: { e: 2 },
      },
    }
    const expected = [
      "a",
      "b.c",
      "b.d.e",
    ]
    const result = []
    eachPath(obj, (path,val) => {
      result.push(path)
    })
    expect(result).toStrictEqual(expected)
  })

  describe('parseRowDataForJsonViewer', () => {
    it('should parse JSON string fields when dataType is JSON', () => {
      const rowData = {
        id: 1,
        jsonField: '{"name": "test", "value": 123}',
        nonJsonField: 'regular text'
      }
      
      const tableColumns = [
        { field: 'id', dataType: 'integer' },
        { field: 'jsonField', dataType: 'JSON' },
        { field: 'nonJsonField', dataType: 'text' }
      ]
      
      const result = parseRowDataForJsonViewer(rowData, tableColumns)
      
      expect(result.id).toBe(1)
      expect(result.jsonField).toEqual({ name: 'test', value: 123 })
      expect(result.nonJsonField).toBe('regular text')
    })
    
    it('should parse JSON string fields when dataType is JSONB', () => {
      const rowData = {
        id: 2,
        jsonbField: '["apple", "banana", "cherry"]',
        otherField: 'text value'
      }
      
      const tableColumns = [
        { field: 'id', dataType: 'integer' },
        { field: 'jsonbField', dataType: 'JSONB' },
        { field: 'otherField', dataType: 'varchar' }
      ]
      
      const result = parseRowDataForJsonViewer(rowData, tableColumns)
      
      expect(result.id).toBe(2)
      expect(result.jsonbField).toEqual(['apple', 'banana', 'cherry'])
      expect(result.otherField).toBe('text value')
    })
    
    it('should detect and parse JSON object strings even when dataType is not JSON', () => {
      const rowData = {
        id: 3,
        jsonLikeField: '{"key": "value", "nested": {"prop": true}}',
        textField: 'normal text'
      }
      
      const tableColumns = [
        { field: 'id', dataType: 'integer' },
        { field: 'jsonLikeField', dataType: 'text' },
        { field: 'textField', dataType: 'varchar' }
      ]
      
      const result = parseRowDataForJsonViewer(rowData, tableColumns)
      
      expect(result.id).toBe(3)
      expect(result.jsonLikeField).toEqual({ key: 'value', nested: { prop: true } })
      expect(result.textField).toBe('normal text')
    })
    
    it('should detect and parse JSON array strings even when dataType is not JSON', () => {
      const rowData = {
        id: 4,
        arrayLikeField: '[1, 2, 3, 4]',
        someField: 'text'
      }
      
      const tableColumns = [
        { field: 'id', dataType: 'integer' },
        { field: 'arrayLikeField', dataType: 'text' },
        { field: 'someField', dataType: 'varchar' }
      ]
      
      const result = parseRowDataForJsonViewer(rowData, tableColumns)
      
      expect(result.id).toBe(4)
      expect(result.arrayLikeField).toEqual([1, 2, 3, 4])
      expect(result.someField).toBe('text')
    })
    
    it('should handle JSON parsing errors gracefully', () => {
      const rowData = {
        id: 5,
        invalidJson: '{name: "missing quotes", broken: json}',
        validField: 'text'
      }
      
      const tableColumns = [
        { field: 'id', dataType: 'integer' },
        { field: 'invalidJson', dataType: 'JSON' },
        { field: 'validField', dataType: 'varchar' }
      ]

      const result = parseRowDataForJsonViewer(rowData, tableColumns)

      expect(result.id).toBe(5)
      expect(result.invalidJson).toBe('{name: "missing quotes", broken: json}') // Should remain unchanged
      expect(result.validField).toBe('text')
    })

    it('should not parse empty strings or non-string values', () => {
      const rowData = {
        id: 6,
        emptyField: '',
        nullField: null,
        numberField: 123
      }
      
      const tableColumns = [
        { field: 'id', dataType: 'integer' },
        { field: 'emptyField', dataType: 'text' },
        { field: 'nullField', dataType: 'text' },
        { field: 'numberField', dataType: 'integer' }
      ]
      
      const result = parseRowDataForJsonViewer(rowData, tableColumns)
      
      expect(result.id).toBe(6)
      expect(result.emptyField).toBe('')
      expect(result.nullField).toBeNull()
      expect(result.numberField).toBe(123)
    })
  })

  describe("binary values", () => {
    it("should treat a typed array as a leaf, not an object to descend into", () => {
      // Without this, Object.keys() on a typed array yields one key per byte,
      // so a megabyte blob produced a million paths.
      const obj = { id: 1, blob: new Uint8Array([1, 2, 3, 4]) };

      expect(getPaths(obj)).toStrictEqual(["id", "blob"]);
    });

    it("should hand the typed array itself to the callback", () => {
      const blob = new Uint8Array([1, 2, 3, 4]);
      const seen = {};
      eachPath({ id: 1, blob }, (path, value) => {
        seen[path] = value;
      });

      expect(seen.blob).toBe(blob);
      expect(seen.id).toBe(1);
    });

    it("should treat the mongodb objectid shape as a leaf", () => {
      const objectId = { buffer: new Uint8Array([1, 2, 3]) };

      expect(getPaths({ _id: objectId, name: "x" })).toStrictEqual(["_id", "name"]);
    });

    it("should still descend into ordinary nested objects", () => {
      const obj = { a: { b: { c: 1 } }, d: [1, 2] };

      expect(getPaths(obj)).toStrictEqual(["a.b.c", "d"]);
    });

    it("should not expand a large buffer when filtering", () => {
      const obj = { data: new Uint8Array(1024), other: "x" };

      expect(deepFilterObjectProps(obj, "data")).toStrictEqual({ data: obj.data });
    });
  });

  describe("binaryBufferOf", () => {
    it("should return the buffer for a typed array", () => {
      const bytes = new Uint8Array([1, 2, 3]);
      expect(binaryBufferOf(bytes)).toBe(bytes);
    });

    it("should unwrap the mongodb objectid shape", () => {
      const bytes = new Uint8Array([1, 2, 3]);
      expect(binaryBufferOf({ buffer: bytes })).toBe(bytes);
    });

    it("should return null for non-binary values", () => {
      expect(binaryBufferOf("hello")).toBeNull();
      expect(binaryBufferOf(null)).toBeNull();
      expect(binaryBufferOf(undefined)).toBeNull();
      expect(binaryBufferOf(42)).toBeNull();
      expect(binaryBufferOf({ a: 1 })).toBeNull();
      expect(binaryBufferOf([1, 2, 3])).toBeNull();
    });
  });
});
