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
  client?: ApprovedClientSnapshot;
  /** The connection the client was approved on. */
  state?: State;
}

export interface ApprovedClientSnapshot {
  /** A hash of the token, the same one the audit log uses as clientId. */
  id: string;
  token: string;
  name: string;
  connectionId: string;
  access: Access;
  approvedAt: number;
}

export interface PendingClient {
  name: string;
}

export interface CliServerOptions {
  bksConfig: { cliSystem: { disabled: boolean } };
  port: Port;
  log?: LogFunctions;
  /** The app's version, reported to MCP clients as the server version. */
  appVersion?: string;
  /** How long a tool call waits for approval before returning APPROVAL_PENDING. */
  mcpApprovalWaitMs?: number;
}
