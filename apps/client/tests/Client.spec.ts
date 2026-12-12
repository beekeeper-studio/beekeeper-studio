import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import { CliError, Client, isCliError, isConnectError } from "../src";
import { JSONRPCErrorCode, JSONRPCErrorException } from "json-rpc-2.0";
import { RpcServer, SocketServerPort } from "@beekeeperstudio/rpc";

// Client is a dead simple wrapper of RpcClient. Most of it is already tested by rpc.spec.ts.
describe("Client communication", () => {
  let tmpDir: string;
  let port: SocketServerPort;
  let app: RpcServer;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bks-rpc-"));
    const socketPath = path.join(tmpDir, "rpc.sock");

    vi.stubEnv("BKS_CLI_SOCKET", socketPath);

    port = new SocketServerPort({
      socketPath,
      logger: {
        // shh... keep it quite
        info() { },
        warn() { },
        error() { },
      },
    });
    app = new RpcServer(port);

    app.initialize();
    await port.start();
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await port.stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("can send a request and get a response", async () => {
    const connections = [
      {
        id: "sid-1",
        name: "Local Dev",
        connectionType: "sqlite",
        readOnlyMode: false,
      },
    ];
    app.addMethod("listOpenConnections", () => ({ connections }));
    await expect(
      new Client().request("listOpenConnections", {}),
    ).resolves.toEqual({
      connections,
    });
  });

  it("rejects with the error the app threw", async () => {
    app.addMethod("listOpenConnections", () => {
      throw new CliError("NOT_APPROVED", "Not approved.");
    });
    const error = await new Client()
      .request("listOpenConnections", {})
      .catch((e) => e);
    expect(isCliError(error)).toBe(true);
    expect(error).toMatchObject({
      message: "Not approved.",
      data: { code: "NOT_APPROVED" },
    });
  });

  it("reports an unknown method as a usage error", async () => {
    const error = await new Client()
      .request("listSchemas" as any, { token: "t" })
      .catch((e) => e);
    expect(error).toBeInstanceOf(JSONRPCErrorException);
    expect(error).toMatchObject({
      code: JSONRPCErrorCode.MethodNotFound,
      message: 'Unknown method "listSchemas".',
    });
  });

  it("rejects with an internal error when the app throws a plain Error", async () => {
    app.addMethod("listOpenConnections", () => {
      throw new Error("boom");
    });
    const error = await new Client()
      .request("listOpenConnections", {})
      .catch((e) => e);
    expect(error).toBeInstanceOf(JSONRPCErrorException);
    expect(error).toMatchObject({
      code: JSONRPCErrorCode.InternalError,
      message: "boom",
    });
  });

  it("calls onConnectError when nothing listens on the socket", async () => {
    const onConnectError = vi.fn();
    const client = new Client({
      socketPath: path.join(tmpDir, "missing.sock"),
      onConnectError,
    });
    const error = await client.request("listOpenConnections", {}).catch((e) => e);
    expect(isConnectError(error)).toBe(true);
    expect(onConnectError).toHaveBeenCalledWith(error);
  });
});
