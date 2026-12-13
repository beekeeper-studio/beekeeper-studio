import type { McpOptions } from "@beekeeperstudio/rpc";
import type { LogFunctions } from "@bksLogger";
import type { State } from "@/handlers/handlerState";
import type { Port, RequestContext } from "@beekeeperstudio/rpc";
import type { Access, QueryAccessKey } from "@beekeeperstudio/client";

export type AccessKey = Exclude<keyof Access, QueryAccessKey>;

export interface CliRequestContext extends RequestContext {
  client?: CliClientSnapshot;
  /** The connection the client was approved on. */
  state?: State;
}

export interface CliClientSnapshot {
  /** A hash of the token, the same one the audit log uses as clientId. */
  id: string;
  token: string;
  name: string;
  connectionId: string;
  access: Access;
  approvedAt: number;
}

export interface McpClientSnapshot extends CliClientSnapshot {
  mcpId: string;
}

export interface PendingClient {
  name: string;
}

export interface CliServerOptions {
  bksConfig: { cliSystem: { disabled: boolean } };
  port: Port;
  log?: LogFunctions;
  /** Serves the methods that have an MCP tool to MCP clients. */
  mcp?: McpOptions;
}
