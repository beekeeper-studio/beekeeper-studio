import { describe, expect, it } from 'vitest'
import { columnIndexItems, prepareIndex, searchPrepared } from '@/store/modules/SearchModule'

const WORDS = ['id', 'user', 'email', 'created_at', 'updated_at', 'status', 'name', 'total', 'order', 'account',
  'amount', 'usr_nm', 'description', 'price', 'quantity', 'address', 'phone', 'country', 'deleted', 'version']

// Timings are reported, not asserted: they depend on the machine.
describe('column index benchmark', () => {
  it('indexes and searches 20k columns', () => {
    const rows = []
    for (let t = 0; t < 1000; t++) {
      for (let c = 0; c < 20; c++) {
        rows.push({ schemaName: `schema_${t % 10}`, tableName: `table_${t}`, columnName: `${WORDS[c]}_${t}`, dataType: 'text' })
      }
    }

    let start = performance.now()
    const index = prepareIndex(columnIndexItems(rows))
    const buildMs = performance.now() - start

    const terms = ['id', 'email', 'crtd', 'usr_nm', 'x']
    const runs = 50
    const perTerm = terms.map((term) => {
      start = performance.now()
      let results = []
      for (let i = 0; i < runs; i++) results = searchPrepared(index, term, 20)
      return { term, meanMs: (performance.now() - start) / runs, results: results.length }
    })

    // process.stdout: this runner hides console.log from passing tests
    const log = (line: string) => process.stdout.write(line + '\n')
    log(`column index: ${rows.length} columns built in ${buildMs.toFixed(1)} ms`)
    for (const r of perTerm) log(`  search "${r.term}": ${r.meanMs.toFixed(2)} ms mean, ${r.results} results`)

    expect(index.entries).toHaveLength(20000)
    expect(perTerm.find((r) => r.term === 'email').results).toBe(20)
  })
})
