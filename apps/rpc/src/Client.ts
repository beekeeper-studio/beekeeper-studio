import { EventEmitter } from "./EventEmitter";
import {
  ConnectionsResult,
  CreateSavedQueryParams,
  EntitiesParams,
  EntitiesResult,
  Methods,
  OpenTabParams,
  OpenTabResult,
  QueryParams,
  QueryResult,
  RequestAccessParams,
  RequestAccessResult,
  RequestOptions,
  SavedQueriesParams,
  SavedQueriesResult,
  SavedQueryParams,
  SavedQueryResult,
  SchemasParams,
  SchemasResult,
  StructureParams,
  StructureResult,
  SwitchTabParams,
  UpdateSavedQueryParams,
} from "./protocol";
import { RpcClient } from "./RpcClient";
import { SocketClientPort } from "./SocketClientPort";
import { defaultCliSocketPath } from "./socketPath";
import { findBksProcess, listProcessAncestry } from "./process";

export const CLI_EXIT_OK = 0;
export const CLI_EXIT_ERROR = 1;
export const CLI_EXIT_USAGE = 2;

const CONNECT_ERROR_CODES = new Set([
  "ENOENT",
  "ECONNREFUSED",
  "EACCES",
  "ENOTSOCK",
  "EPIPE",
  "ECONNRESET",
]);

/** Whether the socket could not be reached, i.e. the app is not running or not listening there. */
export function isConnectError(error: any): boolean {
  return !!error && CONNECT_ERROR_CODES.has(error.code);
}

export interface ClientOptions {
  /** Defaults to the installed app's socket. */
  socketPath?: string;
  /** What the app approves. Defaults to the calling program's process id. */
  id?: string;
  /** Shown in the approval dialog. Defaults to the calling program's name. */
  name?: string;
}

export class Client extends EventEmitter<{ error: (error: unknown) => void }> {
  private readonly rpc: RpcClient<Methods>;
  /** The socket this client talks to. */
  readonly socketPath: string;
  private readonly clientName: string;

  constructor(public readonly options: ClientOptions = {}) {
    super();

    // Reading the process tree is slow on Windows, so skip it when nothing is left to find.
    const caller =
      options.id && options.name
        ? null
        : (findBksProcess(listProcessAncestry(process.ppid)) ?? {
            pid: process.ppid,
            name: "Unknown client",
          });
    this.socketPath = options.socketPath ?? defaultCliSocketPath();
    const port = new SocketClientPort(this.socketPath);

    this.clientName = options.name ?? caller.name;
    this.rpc = new RpcClient<Methods>(port, options.id ?? String(caller.pid));
  }

  getConnections(options: RequestOptions = {}): Promise<ConnectionsResult> {
    return this.request("getConnections", {}, options);
  }

  getSchemas(
    params: SchemasParams = {},
    options: RequestOptions = {},
  ): Promise<SchemasResult> {
    return this.request("getSchemas", params, options);
  }

  getEntities(
    params: EntitiesParams = {},
    options: RequestOptions = {},
  ): Promise<EntitiesResult> {
    return this.request("getEntities", params, options);
  }

  getTableStructure(
    params: StructureParams,
    options: RequestOptions = {},
  ): Promise<StructureResult> {
    return this.request("getTableStructure", params, options);
  }

  runQuery(
    params: QueryParams,
    options: RequestOptions = {},
  ): Promise<QueryResult> {
    return this.request("runQuery", params, options);
  }

  openTab(
    params: OpenTabParams,
    options: RequestOptions = {},
  ): Promise<OpenTabResult> {
    return this.request("openTab", params, options);
  }

  switchTab(
    params: SwitchTabParams,
    options: RequestOptions = {},
  ): Promise<void> {
    return this.request("switchTab", params, options);
  }

  requestAccess(
    params: RequestAccessParams = {},
    options: RequestOptions = {},
  ): Promise<RequestAccessResult> {
    return this.request(
      "requestAccess",
      {
        ...params,
        clientName: params.clientName ?? this.clientName,
      },
      options,
    );
  }

  getSavedQueries(
    params: SavedQueriesParams,
    options: RequestOptions = {},
  ): Promise<SavedQueriesResult> {
    return this.request("getSavedQueries", params, options);
  }

  getSavedQuery(
    params: SavedQueryParams,
    options: RequestOptions = {},
  ): Promise<SavedQueryResult> {
    return this.request("getSavedQuery", params, options);
  }

  createSavedQuery(
    params: CreateSavedQueryParams,
    options: RequestOptions = {},
  ): Promise<SavedQueryResult> {
    return this.request("createSavedQuery", params, options);
  }

  updateSavedQuery(
    params: UpdateSavedQueryParams,
    options: RequestOptions = {},
  ): Promise<void> {
    return this.request("updateSavedQuery", params, options);
  }

  /**
   * Tells the app to stop the request. Only a notification: the request
   * rejects with CancelError once the app replies.
   */
  cancel(id: string): void {
    this.rpc.cancel(id);
  }

  private async request<K extends keyof Methods & string>(
    name: K,
    params: Parameters<Methods[K]>[0],
    options: RequestOptions,
  ): Promise<ReturnType<Methods[K]>> {
    try {
      return await this.rpc.request(name, params, options);
    } catch (error) {
      // Emitted here, not in the socket callbacks, so a listener that throws
      // rejects this request instead of crashing the process.
      if (isConnectError(error)) {
        this.emit("error", error);
      }
      throw error;
    }
  }
}
