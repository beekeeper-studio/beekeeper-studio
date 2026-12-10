import { describe, it, expect, afterEach, vi } from "vitest";
import net from "net";
import os from "os";
import path from "path";
import { PassThrough } from "stream";
import { pipeMcp } from "@/cli/mcp";
import { createProgram } from "@/cli/program";

let sockets = 0;

function nextSocketPath(): string {
  const name = `bks-mcp-it-${process.pid}-${++sockets}`;
  return process.platform === "win32"
    ? `\\\\.\\pipe\\${name}`
    : path.join(os.tmpdir(), `${name}.sock`);
}

const servers: net.Server[] = [];
const connections: net.Socket[] = [];

/** Stands in for the app: a socket server that hands each connection to `onConnection`. */
async function listen(
  onConnection: (socket: net.Socket) => void,
): Promise<string> {
  const socketPath = nextSocketPath();
  // The app's socket server allows half-open connections too.
  const server = net.createServer({ allowHalfOpen: true }, (socket) => {
    connections.push(socket);
    onConnection(socket);
  });
  await new Promise<void>((resolve) => server.listen(socketPath, resolve));
  servers.push(server);
  return socketPath;
}

/** stdin and stdout for pipeMcp, with what reaches stdout collected. */
function stdio() {
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const chunks: Buffer[] = [];
  stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
  return { stdin, stdout, out: () => Buffer.concat(chunks) };
}

const ping = '{"jsonrpc":"2.0","id":1,"method":"ping"}\n';
const pong = '{"jsonrpc":"2.0","id":1,"result":{}}\n';

afterEach(async () => {
  // close() waits for open connections, so a failed test would hang here.
  connections.splice(0).forEach((socket) => socket.destroy());
  await Promise.all(
    servers.splice(0).map(
      (server) => new Promise((resolve) => server.close(resolve)),
    ),
  );
});

describe("bks mcp", () => {
  it("copies bytes both ways without reading them", async () => {
    const received: Buffer[] = [];
    const socketPath = await listen((socket) => {
      socket.on("data", (chunk: Buffer) => {
        received.push(chunk);
        socket.write(chunk);
      });
      socket.on("end", () => socket.end());
    });
    const { stdin, stdout, out } = stdio();

    const done = pipeMcp({ socketPath, stdin, stdout });
    const message = Buffer.from(
      '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"run_query","arguments":{"sql":"select \'é\'"}}}\n',
    );
    // Split inside the two bytes of é: nothing is decoded on the way.
    const split = message.indexOf(Buffer.from("é")) + 1;
    stdin.write(message.subarray(0, split));
    stdin.write(message.subarray(split));
    stdin.end();

    expect(await done).toBe("client");
    expect(Buffer.concat(received)).toEqual(message);
    expect(out()).toEqual(message);
  });

  it("passes on what the app sends after the client closes stdin", async () => {
    const socketPath = await listen((socket) => {
      socket.once("data", () => setTimeout(() => socket.end(pong), 50));
    });
    const { stdin, stdout, out } = stdio();

    const done = pipeMcp({ socketPath, stdin, stdout });
    stdin.end(ping);

    expect(await done).toBe("client");
    expect(out().toString()).toBe(pong);
  });

  it("reports the app closing the connection, and stops reading stdin", async () => {
    const socketPath = await listen((socket) => {
      socket.once("data", () => socket.end());
    });
    const { stdin, stdout } = stdio();

    const done = pipeMcp({ socketPath, stdin, stdout });
    stdin.write(ping);

    expect(await done).toBe("app");
    expect(stdin.isPaused()).toBe(true);
  });

  it("closes the connection when the signal aborts", async () => {
    let hungUp: Promise<void>;
    const connected = Promise.withResolvers<void>();
    const socketPath = await listen((socket) => {
      hungUp = new Promise((resolve) => socket.once("end", resolve));
      connected.resolve();
    });
    const { stdin, stdout } = stdio();
    const controller = new AbortController();

    const done = pipeMcp({
      socketPath,
      stdin,
      stdout,
      signal: controller.signal,
    });
    await connected.promise;
    controller.abort();

    expect(await done).toBe("client");
    await hungUp;
  });

  it("closes the connection when stdout fails", async () => {
    const piped = Promise.withResolvers<void>();
    const socketPath = await listen((socket) =>
      socket.once("data", () => piped.resolve()),
    );
    const { stdin, stdout } = stdio();

    const done = pipeMcp({ socketPath, stdin, stdout });
    // Once a message got through, the pipe is listening for stdout errors.
    stdin.write(ping);
    await piped.promise;
    stdout.emit("error", Object.assign(new Error("write EPIPE"), { code: "EPIPE" }));

    expect(await done).toBe("client");
  });

  it("fails with the connect error when nothing listens", async () => {
    const { stdin, stdout } = stdio();
    const onConnectError = vi.fn();
    const error = await pipeMcp({
      socketPath: nextSocketPath(),
      stdin,
      stdout,
      onConnectError,
    }).catch((e) => e);

    expect(error?.code).toBe("ENOENT");
    expect(onConnectError).toHaveBeenCalledWith(error);
  });

  it("says the app is not running", async () => {
    let err = "";
    const program = createProgram({
      version: "1.2.3",
      preventExit: true,
      output: { writeOut: () => { }, writeErr: (str) => (err += str) },
    });

    const error = await program
      .parseAsync(["mcp", "--socket", nextSocketPath()], { from: "user" })
      .catch((e) => e);

    expect(error?.exitCode).toBe(1);
    expect(err).toContain("Error (NOT_RUNNING)");
  });
});
