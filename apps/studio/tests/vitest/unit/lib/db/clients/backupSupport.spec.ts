import { describe, expect, it } from "vitest";
import type { IDbConnectionServer } from "@/lib/db/backendTypes";
import type { IDbConnectionDatabase } from "@/lib/db/types";
import { GreengageClient } from "@/lib/db/clients/greengage";
import { StarRocksClient } from "@/lib/db/clients/starrocks";

// Neither dialect has a backup/restore command client (see commandClientsFor),
// so they must not advertise backup/restore support inherited from Postgres/MySQL.
describe.each([
  ["GreengageClient", GreengageClient],
  ["StarRocksClient", StarRocksClient],
])("%s.supportedFeatures", (_name, Client) => {
  it("does not report backup/restore support", async () => {
    const client = new Client(
      { config: { readOnlyMode: false } } as unknown as IDbConnectionServer,
      { database: "db" } as IDbConnectionDatabase
    );
    (client as any).version = { number: 150000 };

    const features = await client.supportedFeatures();

    expect(features.backups).toBe(false);
    expect(features.backDirFormat).toBe(false);
    expect(features.restore).toBe(false);
  });
});
