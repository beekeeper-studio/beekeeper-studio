import { describe, it, expect, vi } from "vitest";

// Neither database runs in the integration suite, so these check the clients
// against canned driver output instead.
vi.mock('sqlanywhere', () => ({ default: { createConnection: vi.fn() } }));

import { filterBySchema } from "@/lib/db/clients/utils";
import { SnowflakeClient } from "@commercial/backend/lib/db/clients/snowflake";
import { SQLAnywhereClient } from "@commercial/backend/lib/db/clients/anywhere";

describe('filterBySchema', () => {
  const rows = [
    { name: 't', schema: 'a' },
    { name: 't', schema: 'b' },
    { name: 'u', schema: 'c' },
  ];
  const getSchema = (r: typeof rows[number]) => r.schema;

  it('returns every row without a filter', () => {
    expect(filterBySchema(rows, undefined, getSchema)).toEqual(rows);
    expect(filterBySchema(rows, { schema: null }, getSchema)).toEqual(rows);
  });

  it('keeps only the requested schema', () => {
    expect(filterBySchema(rows, { schema: 'b' }, getSchema)).toEqual([{ name: 't', schema: 'b' }]);
  });

  it('applies only and ignore when no schema is given', () => {
    expect(filterBySchema(rows, { schema: null, only: ['a', 'c'] }, getSchema).map(getSchema)).toEqual(['a', 'c']);
    expect(filterBySchema(rows, { schema: null, ignore: ['a'] }, getSchema).map(getSchema)).toEqual(['b', 'c']);
  });
});

describe('Snowflake schema filter', () => {
  // SHOW VIEWS / SHOW MATERIALIZED VIEWS IN DATABASE return every schema
  function client(rows: any[]) {
    const c = Object.create(SnowflakeClient.prototype);
    c.driverExecuteSingle = vi.fn().mockResolvedValue({ rows });
    return c as SnowflakeClient;
  }

  it('listViews returns only views from the requested schema', async () => {
    const c = client([
      { name: 'V', schema_name: 'A', is_materialized: 'false' },
      { name: 'V', schema_name: 'B', is_materialized: 'false' },
      { name: 'MV', schema_name: 'A', is_materialized: 'true' },
    ]);
    expect(await c.listViews({ schema: 'A' })).toEqual([{ name: 'V', schema: 'A' }]);
    expect(await c.listViews({ schema: 'B' })).toEqual([{ name: 'V', schema: 'B' }]);
  });

  it('listMaterializedViews returns only materialized views from the requested schema', async () => {
    const c = client([
      { name: 'MV', schema_name: 'A' },
      { name: 'MV', schema_name: 'B' },
    ]);
    expect(await c.listMaterializedViews({ schema: 'B' })).toEqual([{ name: 'MV', schema: 'B' }]);
  });
});

describe('SQL Anywhere schema filter', () => {
  function client() {
    const c = Object.create(SQLAnywhereClient.prototype);
    c.driverExecuteSingle = vi.fn().mockResolvedValue({ rows: [] });
    return c as SQLAnywhereClient & { driverExecuteSingle: ReturnType<typeof vi.fn> };
  }

  // listViews and listMaterializedViews used to add a second WHERE, so any
  // schema filter made the query fail
  it.each(['listTables', 'listViews', 'listMaterializedViews'])('%s filters on the owner in one WHERE clause', async (method) => {
    const c = client();
    await c[method]({ schema: 'app' });
    const sql: string = c.driverExecuteSingle.mock.calls[0][0];
    expect(sql.match(/\bWHERE\b/g)).toHaveLength(1);
    expect(sql).toContain(`AND [u].[user_name] = 'app'`);
  });
});
