import type { LogFunctions } from "@bksLogger";
import type { State } from "@/handlers/handlerState";
import type {
  Access,
  Port,
  QueryAccessKey,
  RequestContext,
} from "@beekeeperstudio/rpc";

export type AccessKey = Exclude<keyof Access, QueryAccessKey>;

export interface CliRequestContext extends RequestContext {
  client?: CliClientSnapshot;
  /** The connection the client was approved on. */
  state?: State;
  /** Set for calls from an MCP client. Comes from its socket, never from the params. */
  mcp?: McpCaller;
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

/** The MCP client a tool call came from. */
export interface McpCaller {
  /** One per socket. */
  id: string;
  name: string;
}

export interface CliServerOptions {
  bksConfig: { cliSystem: { disabled: boolean } };
  /** MCP is served too when this is a SocketServerPort. */
  port: Port;
  log?: LogFunctions;
  /** Reported to MCP clients as the server's version. */
  appVersion: string;
}
