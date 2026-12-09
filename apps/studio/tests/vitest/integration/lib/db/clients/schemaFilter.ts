import { describe, expect, test } from 'vitest'
import { DBTestUtil } from '@tests/lib/db'

/**
 * Shared checks that listTables, listViews, listMaterializedViews and
 * listRoutines honour `filter.schema`.
 *
 * The spec creates the same entity names in two schemas (see
 * `schemaFilterNames`) before these tests run. Each method is then called with
 * `{ schema }` for both schemas, and must return:
 *  - only entities from that schema, and
 *  - each fixture entity exactly once, so a lookup by name within a schema is
 *    never ambiguous.
 *
 * A method whose entity kind is not in `kinds` (the database or this client
 * does not support it) is still called, and must still return nothing from
 * another schema.
 */

export type SchemaFilterKind = 'table' | 'view' | 'materializedView' | 'routine'

export const schemaFilterNames: Record<SchemaFilterKind, string> = {
  table: 'bks_dup_table',
  view: 'bks_dup_view',
  materializedView: 'bks_dup_matview',
  routine: 'bks_dup_routine',
}

export interface SchemaFilterFixture {
  /** Two schemas that both hold the fixture entities. */
  schemas: [string, string]
  /** Entity kinds the spec created in both schemas. */
  kinds: SchemaFilterKind[]
  /** Maps a fixture name to how the database reports it (e.g. upper case on Oracle). */
  reportedName?: (name: string) => string
}

const methods: { method: string, kind: SchemaFilterKind }[] = [
  { method: 'listTables', kind: 'table' },
  { method: 'listViews', kind: 'view' },
  { method: 'listMaterializedViews', kind: 'materializedView' },
  { method: 'listRoutines', kind: 'routine' },
]

export function runSchemaFilterTests(getUtil: () => DBTestUtil, fixture: SchemaFilterFixture) {
  describe('Schema filter', () => {
    for (const { method, kind } of methods) {
      for (const schemaIndex of [0, 1]) {
        test(`${method} returns only entities from the requested schema (#${schemaIndex + 1})`, async () => {
          const schema = fixture.schemas[schemaIndex]
          const results: { name: string, schema?: string }[] =
            await getUtil().connection[method]({ schema })

          const otherSchemas = results.filter((r) => r.schema !== schema)
          expect(otherSchemas).toEqual([])

          if (fixture.kinds.includes(kind)) {
            const rawName = schemaFilterNames[kind]
            const name = fixture.reportedName ? fixture.reportedName(rawName) : rawName
            const matches = results.filter((r) => r.name === name)
            expect(matches).toHaveLength(1)
            expect(matches[0].schema).toBe(schema)
          }
        })
      }
    }
  })
}
