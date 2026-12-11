import { describe, it, expect, vi } from "vitest";
import { BigQueryClient, parseRowData } from '@/lib/db/clients/bigquery'

describe("BigQuery unit tests", () => {
  describe("parseRowData", () => {
    it("should pass through primitive values unchanged", () => {
      const data = [{ id: 1, name: "beekeeper", active: true, missing: null }]
      expect(parseRowData(data)).toEqual([
        { id: 1, name: "beekeeper", active: true, missing: null },
      ])
    })

    it("should unwrap objects that expose a `value` property", () => {
      // BigQuery wraps DATE/TIMESTAMP/etc. as objects with a `value` string
      const data = [{ created: { value: "2026-06-24" } }]
      expect(parseRowData(data)).toEqual([{ created: "2026-06-24" }])
    })

    it("should call toFixed() on big.js 'Big' numerics", () => {
      // NUMERIC / BIGNUMERIC come back as big.js Big instances, which
      // serialize via toFixed() rather than exposing a `value` property
      const big = { toFixed: () => "12345.6789" }
      const data = [{ amount: big }]
      expect(parseRowData(data)).toEqual([{ amount: "12345.6789" }])
    })

    it("should prefer `value` over toFixed when both are present", () => {
      const both = { value: "wrapped", toFixed: () => "fixed" }
      const data = [{ col: both }]
      expect(parseRowData(data)).toEqual([{ col: "wrapped" }])
    })

    it("should leave plain objects without `value`/`toFixed` untouched", () => {
      const nested = { a: 1, b: 2 }
      const data = [{ payload: nested }]
      expect(parseRowData(data)).toEqual([{ payload: { a: 1, b: 2 } }])
    })

    it("should not treat null as an object", () => {
      const data = [{ nothing: null }]
      expect(parseRowData(data)).toEqual([{ nothing: null }])
    })

    it("should handle mixed columns and multiple rows", () => {
      const data = [
        {
          id: 1,
          price: { toFixed: () => "9.99" },
          created: { value: "2026-01-01" },
          label: "first",
        },
        {
          id: 2,
          price: { toFixed: () => "0.00" },
          created: { value: "2026-12-31" },
          label: "second",
        },
      ]
      expect(parseRowData(data)).toEqual([
        { id: 1, price: "9.99", created: "2026-01-01", label: "first" },
        { id: 2, price: "0.00", created: "2026-12-31", label: "second" },
      ])
    })

    it("should return an empty array for empty input", () => {
      expect(parseRowData([])).toEqual([])
    })
  })
})

describe("BigQuery query execution", () => {
  const makeClient = () => {
    const client = Object.create(BigQueryClient.prototype) as BigQueryClient;
    const job = {
      id: "job-1",
      metadata: { statistics: { query: { totalBytesBilled: String(1024 ** 4) } } },
      cancel: vi.fn().mockResolvedValue([{}]),
    };
    client.client = { createQueryJob: vi.fn().mockResolvedValue([job]) } as any;
    return { client, job };
  };

  it("passes the caller's dry-run option in the third argument", async () => {
    const { client } = makeClient();
    const query = await client.query("SELECT 1", 7, { dryRun: true });
    const result = await query.execute();

    expect((client.client.createQueryJob as any).mock.calls).toHaveLength(1);
    expect((client.client.createQueryJob as any).mock.calls[0][0]).toMatchObject({
      query: "SELECT 1",
      dryRun: true,
    });
    expect(result[0].rows[0].onDemandPricingEstimateUSD).toBe(6.25);
  });

  it("uses the created job when retrieving rows instead of running SQL twice", async () => {
    const { client, job } = makeClient();
    const execute = vi.spyOn(client, "driverExecuteSingle").mockResolvedValue({
      rows: [{ id: 1 }], columns: [], arrayMode: false, data: [], rowCount: 1
    } as any);
    const query = await client.query("SELECT 1", 7, {});
    await query.execute();

    expect(client.client.createQueryJob).toHaveBeenCalledTimes(1);
    expect(execute).toHaveBeenCalledWith("SELECT 1", { job });
  });

  it("rejects write SQL in read-only mode before creating a job", async () => {
    const { client } = makeClient();
    client.readOnlyMode = true;
    vi.spyOn(client as any, "identifyCommands").mockReturnValue([{ type: "INSERT" }]);
    vi.spyOn(client as any, "violatesReadOnly").mockReturnValue(true);

    const query = await client.query("INSERT INTO t VALUES (1)", 7, {});
    await expect(query.execute()).rejects.toThrow();
    expect(client.client.createQueryJob).not.toHaveBeenCalled();
  });
});
