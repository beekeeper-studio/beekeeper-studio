import { IConnection } from "@/common/interfaces/IConnection";
import { CloudClient } from "@/lib/cloud/CloudClient";
import { BasicDatabaseClient } from "@/lib/db/clients/BasicDatabaseClient";
import { CancelableQuery } from "@/lib/db/models";
import { IDbConnectionPublicServer } from "@/lib/db/serverTypes";
import { Export } from "@/lib/export";
import ImportClass from "@/lib/import"
import { SqlGenerator } from "@shared/lib/sql/SqlGenerator";
import type {
  CliClientSnapshot,
  McpClientSnapshot,
} from "@/services/cliServer/types";
import type { DialectData } from "@shared/lib/dialects/models";
import { ChildProcessWithoutNullStreams } from "child_process";
import { MessagePortMain } from "electron";
import { FSWatcher } from "fs";
import fs from "fs";
import tmp from 'tmp';
import rawLog from "@bksLogger";
import type { CliRendererClient } from "@/services/cliServer/CliRendererClient";

const log = rawLog.scope("handlerState");

export interface TempFile {
  fileObject: tmp.FileResult,
  fileHandle: fs.promises.FileHandle
}

export class State {
  constructor(readonly id: string) {}

  port: MessagePortMain = null
  cliRendererPort: MessagePortMain = null;
  rendererClient!: CliRendererClient;
  server: IDbConnectionPublicServer = null;
  usedConfig: IConnection = null;
  connection: BasicDatabaseClient<any, any> = null;
  transactionTimeouts: Map<number, NodeJS.Timeout> = new Map();
  database: string = null;
  defaultSchema: string | null = null;
  username: string = null;
  queries: Map<string, CancelableQuery> = new Map();
  generator: SqlGenerator = null;
  exports: Map<string, Export> = new Map();
  imports: Map<string, ImportClass> = new Map();
  backupProc: ChildProcessWithoutNullStreams = null;

  cloudClient: CloudClient = null;
  workspaceId: number = null;

  connectionAbortController: AbortController = null;

  /** Set when connected. */
  dialectData: DialectData = null;

  cliClients: (CliClientSnapshot | McpClientSnapshot)[] = [];
  /** Aborted when the connection closes, so CLI requests waiting on its window end with it. */
  cliRequestsAbort: AbortController = new AbortController();

  // enums
  enumsInitialized = false;

  private enumWatcher: FSWatcher = null;

  set watcher(value: FSWatcher) {
    if (this.enumWatcher != null) this.enumWatcher.close();
    this.enumWatcher = value;
  }

  // temp files
  tempFiles: Map<string, TempFile> = new Map();

  findMcpClient(mcpId: string): McpClientSnapshot | undefined {
    return this.cliClients.find(
      (client): client is McpClientSnapshot =>
        "mcpId" in client && client.mcpId === mcpId,
    );
  }

  revokeCliClient(token: string): void {
    this.cliClients = this.cliClients.filter(
      (client) => client.token !== token,
    );
    this.rendererClient?.notify("cli/setClients", this.cliClients);
  }
}

/** State per renderer session, keyed by `sId` */
const states = new Map<string, State>();

// I kinda hate this tbh. modifying could be scary
export function state(id: string): State {
  return states.get(id);
}

/** Send a message to every renderer session. */
export function broadcast(message: unknown): void {
  for (const state of states.values()) {
    try {
      state.port.postMessage(message);
    } catch (e) {
      log.debug("Failed to broadcast message", e);
    }
  }
}

export function newState(id: string): void {
  states.set(id, new State(id));
}

/** All states that have a connection. */
export function getConnectedStates(): State[] {
  const ret = [];
  for (const state of states.values()) {
    if (state.connection) {
      ret.push(state);
    }
  }
  return ret;
}

export async function removeState(id: string): Promise<void> {
  const state = states.get(id);
  if (!state) return;
  for (const file of state.tempFiles.values()) {
    if (file.fileHandle) {
      await file.fileHandle.close().catch();
    }

    if (file.fileObject) {
      try {
        file.fileObject.removeCallback()
      } catch {}
    }
  }
  state.tempFiles.clear();
  states.delete(id);
}

export const errorMessages = {
  noUsername: 'No username provided',
  noGenerator: 'No sql generator found',
  noDatabase: 'No database connection found',
  noServer: 'No server found',
  noQuery: 'Query not found',
  noExport: 'Export not found',
  noImport: 'Import not found'
};

export function getDriverHandler(name: string) {
  return async function({sId }: { sId: string }): Promise<any> {
    checkConnection(sId);
    return await state(sId).connection[name]();
  }
}

export function checkConnection(sId: string) {
  if (!state(sId).connection) {
    throw new Error(errorMessages.noDatabase);
  }
}

