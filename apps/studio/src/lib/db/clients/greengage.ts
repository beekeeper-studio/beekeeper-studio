import { PostgresClient } from "./postgresql";
import { IDbConnectionServer } from "../backendTypes";
import { IDbConnectionDatabase } from "../types";
import { SupportedFeatures } from "../models";

export class GreengageClient extends PostgresClient {
  constructor(server: IDbConnectionServer, database: IDbConnectionDatabase) {
    super(server, database);
  }

  // Greengage has no backup/restore command client, so don't inherit Postgres' support
  async supportedFeatures(): Promise<SupportedFeatures> {
    return {
      ...(await super.supportedFeatures()),
      backups: false,
      backDirFormat: false,
      restore: false,
    };
  }
}
