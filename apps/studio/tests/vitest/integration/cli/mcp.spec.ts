import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from "vitest";
import os from "os";
import path from "path";
import { PassThrough } from "stream";
import {
  Client as McpClient,
  type CallToolResult,
} from "@modelcontextprotocol/client";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { RpcServer, SocketServerPort } from "@beekeeperstudio/rpc";
import { tools } from "@/cli/mcpTools";
import { serveMcp } from "@/cli/mcp";

const socketPath =
  process.platform === "win32"
    ? `\\\\.\\pipe\\bks-mcp-it-${process.pid}`
    : path.join(os.tmpdir(), `bks-mcp-it-${process.pid}.sock`);

function text(result: CallToolResult): string {
  return result.content
    .map((block) => (block.type === "text" ? block.text : ""))
    .join("\n");
}

describe("serveMcp", () => {
  let mcpClient: McpClient;
  let stdin: PassThrough;
  let stdout: PassThrough;
  let served: Promise<void>;
  let serverPort: SocketServerPort;
  let listOpenConnections: Mock<(...args: unknown[]) => unknown>;

  beforeEach(async () => {
    serverPort = new SocketServerPort({ socketPath, logger: console });

    stdin = new PassThrough();
    stdout = new PassThrough();

    served = serveMcp({ socketPath, version: "1.0.0", stdin, stdout });
    mcpClient = new McpClient({ name: "test-agent", version: "1" });
    await mcpClient.connect(new StdioServerTransport(stdout, stdin));

    const server = new RpcServer(serverPort, {
      mcp: { serverInfo: { name: "beekeeper-studio", version: "9.9.9" } },
    });

    listOpenConnections = vi.fn(() => ({ connections: [] }));

    server.addMethod("listOpenConnections", listOpenConnections, {
      mcpTool: tools.listOpenConnections,
    });
  });

  afterEach(async () => {
    await mcpClient.close();
    stdout.end();
    stdin.end();
    await served;
    await serverPort.stop();
  });

  it("lists every tool while the app is closed", async () => {
    const { tools } = await mcpClient.listTools();
    expect(tools.map((tool) => tool.name)).toStrictEqual(
      Object.values(tools).map((tool) => tool.name),
    );
  });

  it("can only call a tool if beekeeper studio is running", async () => {
    const refused = await mcpClient.callTool({ name: "list_open_connections" });
    expect(refused.isError).toBe(true);
    expect(text(refused)).toContain("Error (NOT_RUNNING)");

    await serverPort.start();

    const result = await mcpClient.callTool({ name: "list_open_connections" });
    expect(result.isError).toBeFalsy();
    expect(listOpenConnections).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ mcp: expect.objectContaining({ name: "test-agent" }) }),
    );
  });

  it("reconnects when the app restarts", async () => {
    await serverPort.start();
    await mcpClient.callTool({ name: "list_open_connections" });
    await serverPort.stop();

    const refused = await mcpClient.callTool({ name: "list_open_connections" });
    expect(refused.isError).toBe(true);

    await serverPort.start();
    const result = await mcpClient.callTool({ name: "list_open_connections" });
    expect(result.isError).toBeFalsy();
  });
});
