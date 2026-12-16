import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import { Client, isCancelError } from "../src";
import { RpcServer, SocketServerPort } from "@beekeeperstudio/rpc";

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Client is a simple wrapper of RpcClient. Complete tests are written in @beekeeperstudio/rpc.
describe("Client", () => {
  let tmpDir: string;
  let port: SocketServerPort;
  let app: RpcServer;
  let client: Client;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bks-rpc-"));
    const socketPath = path.join(tmpDir, "rpc.sock");

    vi.stubEnv("BKS_CLI_SOCKET", socketPath);

    port = new SocketServerPort({
      socketPath,
      logger: {
        // shh... keep it quite
        info() {},
        warn() {},
        error() {},
      },
    });
    app = new RpcServer(port);
    client = new Client();

    await port.start();
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await port.stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("can send a request and get a response", async () => {
    app.addMethod("listOpenConnections", () => ({ connections: [] }));
    await expect(client.request("listOpenConnections", {})).resolves.toEqual({
      connections: [],
    });
  });

  it("can cancel a request by id", async () => {
    const { promise: isRunning, resolve } = Promise.withResolvers<void>();
    app.addMethod("executeQuery", async () => {
      resolve();
      await delay(60_000);
      throw "not cancelled";
    });
    const error = client
      .request("executeQuery", { token: "t", sql: "select 1" }, { id: "id-1" })
      .catch((e) => e);
    await isRunning;
    client.cancel("id-1");
    expect(isCancelError(await error)).toBe(true);
  });

  it("can notify", async () => {
    const method = vi.fn();
    app.addMethod("listOpenConnections", method);
    client.notify("listOpenConnections", {});
    await vi.waitFor(() => expect(method).toHaveBeenCalled());
  });
});
