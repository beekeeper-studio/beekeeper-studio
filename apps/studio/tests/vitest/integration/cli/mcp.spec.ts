import { describe, it, expect, beforeEach, afterEach } from "vitest";
import net from "net";
import os from "os";
import path from "path";
import { PassThrough } from "stream";
import { pipeMcp } from "@/cli/mcp";

/** Stands in for the app: sends back whatever the client sends. */
async function createEchoServer() {
  const socketPath =
    process.platform === "win32"
      ? `\\\\.\\pipe\\bks-mcp-it-${process.pid}`
      : path.join(os.tmpdir(), `bks-mcp-it-${process.pid}.sock`);
  const connected = Promise.withResolvers<void>();
  const received = Promise.withResolvers<void>();
  let connection: net.Socket | undefined;

  // The app's socket server allows half-open connections too.
  const server = net.createServer({ allowHalfOpen: true }, (socket) => {
    connection = socket;
    socket.once("data", () => received.resolve());
    socket.pipe(socket);
    connected.resolve();
  });
  await new Promise<void>((resolve) => server.listen(socketPath, resolve));

  return {
    socketPath,
    waitUntilConnected: () => connected.promise,
    waitForClientMessage: () => received.promise,
    end: () => connection.end(),
    async close() {
      // close() waits for open connections, so a failed test would hang here.
      connection?.destroy();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

describe("pipeMcp", () => {
  let server: Awaited<ReturnType<typeof createEchoServer>>;

  beforeEach(async () => {
    server = await createEchoServer();
  });

  afterEach(async () => {
    await server.close();
  });

  it("passes bytes through unchanged, even when stdin closes right away", async () => {
    const stdin = new PassThrough();
    const stdout = new PassThrough();

    const pipe = pipeMcp({ socketPath: server.socketPath, stdin, stdout });

    stdin.end("test input\n");

    await expect(pipe).resolves.toEqual({ endedBy: "client" });

    expect(stdout.read().toString()).toBe("test input\n");
  });

  it("reports the app closing the connection, and stops reading stdin", async () => {
    const stdin = new PassThrough();

    const pipe = pipeMcp({
      socketPath: server.socketPath,
      stdin,
      stdout: new PassThrough(),
    });

    stdin.write("test input\n");

    await server.waitForClientMessage();

    server.end();

    await expect(pipe).resolves.toEqual({ endedBy: "server" });
    expect(stdin.isPaused()).toBe(true);
  });

  it("closes the connection when the signal aborts", async () => {
    const controller = new AbortController();

    const pipe = pipeMcp({
      socketPath: server.socketPath,
      stdin: new PassThrough(),
      stdout: new PassThrough(),
      signal: controller.signal,
    });

    await server.waitUntilConnected();

    controller.abort();

    await expect(pipe).resolves.toEqual({ endedBy: "client" });
  });

  it("closes the connection when stdout fails", async () => {
    const stdin = new PassThrough();
    const stdout = new PassThrough();

    const pipe = pipeMcp({ socketPath: server.socketPath, stdin, stdout });

    // Once a message got through, the pipe is listening for stdout errors.
    stdin.write("test input\n");

    await server.waitForClientMessage();

    stdout.emit(
      "error",
      Object.assign(new Error("write EPIPE"), { code: "EPIPE" }),
    );

    await expect(pipe).resolves.toEqual({ endedBy: "client" });
  });
});
