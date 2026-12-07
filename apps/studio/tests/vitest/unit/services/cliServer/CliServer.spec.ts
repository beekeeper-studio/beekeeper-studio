// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { RpcClient } from "@beekeeperstudio/rpc/internal";
import { CliServer } from "@/services/cliServer/CliServer";

describe("CliServer", () => {
  let serverPort: MessagePort;
  let clientPort: MessagePort;
  let server: CliServer;
  let client: RpcClient;

  beforeEach(() => {
    const channel = new MessageChannel();
    serverPort = channel.port1;
    clientPort = channel.port2;
    server = new CliServer({
      bksConfig: { cliSystem: { disabled: true } },
      port: serverPort,
    });
    server.initialize();
    client = new RpcClient(clientPort, "1");
  });

  afterEach(() => {
    serverPort.close();
    clientPort.close();
  });

  it("refuses calls without running them while the CLI is switched off", async () => {
    const mockFunc = vi.fn();
    server.register("test", mockFunc);

    await expect(client.request("test")).rejects.toMatchObject({
      code: "CLI_DISABLED",
    });
    expect(mockFunc).not.toHaveBeenCalled();
  });
});
