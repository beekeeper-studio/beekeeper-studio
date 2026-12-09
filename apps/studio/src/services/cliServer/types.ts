import type {
  Access,
  Port,
  QueryAccessKey,
  RequestContext,
} from "@beekeeperstudio/rpc";

export type AccessKey = Exclude<keyof Access, QueryAccessKey>;

export interface CliRequestContext extends RequestContext {
  tokenInfo?: TokenInfo;
}

export interface ApprovedClientSnapshot {
  token: string;
  name: string;
  connectionId: string;
  access: Access;
  approvedAt: number;
}

export interface PendingClient {
  token: string;
  name: string;
  answer: Promise<Access | null>;
}

export interface TokenInfo {
  token: string;
  clientName: string;
  connectionId: string;
}

export interface CliServerOptions {
  bksConfig: { cliSystem: { disabled: boolean } };
  port: Port;
}
