// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { JSONRPCErrorCode } from "json-rpc-2.0";
import fs from "fs";
import net from "net";
import os from "os";
import path from "path";
import {
  SocketServerPort,
  SocketServerPortError,
  SocketServerPortOptions,
} from "@/lib/rpc/SocketServerPort";
import { RpcServer } from "@/lib/rpc/RpcServer";
import { RpcErrorCode } from "@/lib/rpc/protocol";
import type { RequestContext } from "@/lib/rpc/protocol";

const quiet = { info() {}, warn() {}, error() {} };

const unix = process.platform !== "win32";

let dir: string;
let socketPath: string;
let adapters: SocketServerPort[];

interface App {
  adapter: SocketServerPort;
  server: RpcServer;
}

function createApp(options: Partial<SocketServerPortOptions> = {}): App {
  const port = new SocketServerPort({ socketPath, logger: quiet, ...options });
  adapters.push(port);
  const server = new RpcServer(port);
  return { adapter: port, server };
}

/** Writes raw text, optionally half-closes, and resolves with everything the server sent back. */
function sendRawString(text: string, { end = false } = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection(socketPath);
    let received = "";
    socket.setEncoding("utf8");
    socket.on("connect", () => {
      if (end) {
        socket.end(text);
      } else {
        socket.write(text);
      }
    });
    socket.on("data", (chunk: string) => {
      received += chunk;
    });
    socket.on("close", () => resolve(received));
    socket.on("error", reject);
  });
}

async function send(request: object): Promise<unknown> {
  const line = await sendRawString(JSON.stringify(request) + "\n");
  return JSON.parse(line);
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "bks-cliserver-"));
  socketPath = unix
    ? path.join(dir, "cli.sock")
    : `\\\\.\\pipe\\bks-cliserver-${process.pid}-${Date.now()}`;
  adapters = [];
});

afterEach(async () => {
  for (const adapter of adapters) {
    await adapter.stop();
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

/** A JSON-RPC request object. */
function req(id: string | number | null, method: string, params?: object) {
  return params === undefined
    ? { jsonrpc: "2.0", id, method }
    : { jsonrpc: "2.0", id, method, params };
}

function error(
  id: string | number | null,
  code: number,
  message: string,
  data?: object,
) {
  return {
    jsonrpc: "2.0",
    id,
    error: data ? { code, message, data } : { code, message },
  };
}

describe("SocketServerPort", () => {
  it("serializes a bigint result", async () => {
    const app = createApp();
    app.server.addMethod("method1", () => ({
      small: BigInt(1),
      big: BigInt("9007199254740993"),
    }));
    await app.adapter.start();

    await expect(send(req("1", "method1"))).resolves.toEqual({
      jsonrpc: "2.0",
      id: "1",
      result: { small: 1, big: "9007199254740993" },
    });
  });

  it("answers text that is not JSON with a parse error", async () => {
    const server = createApp();
    await server.adapter.start();

    await expect(sendRawString("not json\n")).resolves.toBe(
      JSON.stringify(error(null, JSONRPCErrorCode.ParseError, "Parse error")) +
        "\n",
    );
  });

  it("answers a client that half-closes without a trailing newline", async () => {
    const server = createApp();
    server.server.addMethod("method1", async () => ({ pong: true }));
    await server.adapter.start();

    await expect(
      sendRawString(JSON.stringify(req("1", "method1")), { end: true }),
    ).resolves.toBe(
      JSON.stringify({ jsonrpc: "2.0", id: "1", result: { pong: true } }) +
        "\n",
    );
  });

  it("rejects an oversized request before its line ends", async () => {
    const server = createApp({ maxRequestBytes: 64 });
    let called = false;
    server.server.addMethod("method1", async () => {
      called = true;
      return {};
    });
    await server.adapter.start();

    await expect(
      send(req("1", "method1", { sql: "x".repeat(200) })),
    ).resolves.toEqual(
      error(
        null,
        JSONRPCErrorCode.InvalidRequest,
        "Request is larger than 64 bytes.",
      ),
    );
    expect(called).toBe(false);
  });

  it("tells a running method when its caller hangs up", async () => {
    const app = createApp();
    const started = Promise.withResolvers<void>();
    let signal: AbortSignal;
    app.server.addMethod("method1", (_params, context: RequestContext) => {
      signal = context.signal;
      started.resolve();
      return new Promise((resolve) => setTimeout(resolve, 60_000));
    });
    await app.adapter.start();

    const socket = net.createConnection(socketPath);
    socket.write(JSON.stringify(req("1", "method1")) + "\n");
    await started.promise;
    socket.destroy();

    await vi.waitFor(() => expect(signal.aborted).toBe(true));
  });

  it("cancels a running request on a $/cancelRequest notification", async () => {
    const server = createApp();
    server.server.addMethod("method1", () => new Promise(() => {}));
    await server.adapter.start();

    const response = send(req("id-123", "method1"));
    await new Promise((resolve) => setTimeout(resolve, 20));
    const notification = {
      jsonrpc: "2.0",
      method: "$/cancelRequest",
      params: { id: "id-123" },
    };
    // A notification gets nothing back.
    await expect(
      sendRawString(JSON.stringify(notification) + "\n"),
    ).resolves.toBe("");

    await expect(response).resolves.toEqual(
      error(
        "id-123",
        RpcErrorCode.RequestCancelled,
        "The request was cancelled.",
      ),
    );
  });

  describe("streams", () => {
    const opening =
      '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}\n' +
      '{"jsonrpc":"2.0","method":"notifications/initialized"}\n';

    it("hands the connection to a stream listener with what was read", async () => {
      const app = createApp();
      app.server.addMethod("method1", async () => ({ ok: true }));
      const streams: string[] = [];
      app.adapter.on("stream", (event) => {
        if (event.message.method !== "initialize") {
          return;
        }
        event.preventDefault();
        const { socket } = event;
        streams.push(event.received);
        socket.on("data", (chunk) => socket.end(`echo ${chunk}`));
        socket.resume();
        socket.write("hello\n");
      });
      await app.adapter.start();

      const received = await new Promise<string>((resolve, reject) => {
        const socket = net.createConnection(socketPath);
        let text = "";
        socket.setEncoding("utf8");
        socket.on("data", (chunk: string) => {
          text += chunk;
          if (text === "hello\n") {
            socket.write("more\n");
          }
        });
        socket.on("connect", () => socket.write(opening));
        socket.on("close", () => resolve(text));
        socket.on("error", reject);
      });

      expect(streams).toEqual([opening]);
      expect(received).toBe("hello\necho more\n");
      // Other requests on the same server are still answered here.
      await expect(send(req("1", "method1", {}))).resolves.toEqual({
        jsonrpc: "2.0",
        id: "1",
        result: { ok: true },
      });
    });

    it("answers the message itself when no listener takes it over", async () => {
      const app = createApp();
      app.server.addMethod("method1", async () => ({ ok: true }));
      const seen: string[] = [];
      app.adapter.on("stream", (event) => seen.push(event.message.method));
      await app.adapter.start();

      await expect(send(req("1", "method1", {}))).resolves.toEqual({
        jsonrpc: "2.0",
        id: "1",
        result: { ok: true },
      });
      expect(seen).toEqual(["method1"]);
    });

    it("closes handed-off connections on stop", async () => {
      const app = createApp();
      const handedOff = Promise.withResolvers<void>();
      app.adapter.on("stream", (event) => {
        event.preventDefault();
        event.socket.resume();
        handedOff.resolve();
      });
      await app.adapter.start();

      const closed = sendRawString(opening);
      await handedOff.promise;
      await app.adapter.stop();

      await expect(closed).resolves.toBe("");
    });
  });

  it("refuses to start without a socket path", async () => {
    const adapter = new SocketServerPort({ socketPath: "" });
    const error = await adapter.start().then(
      () => null,
      (e) => e,
    );
    expect(error).toBeInstanceOf(SocketServerPortError);
    expect(error.code).toBe(SocketServerPortError.SocketPathNotProvided);
  });

  it.runIf(unix)(
    "replaces a socket file left behind by a crashed instance",
    async () => {
      const stale = net.createServer();
      await new Promise<void>((resolve) => stale.listen(socketPath, resolve));
      // Closing without unlinking is what a crash leaves behind on disk.
      await new Promise<void>((resolve) => {
        stale.close(() => resolve());
      });
      if (!fs.existsSync(socketPath)) {
        fs.writeFileSync(socketPath, "");
      }

      const server = createApp();
      server.server.addMethod("method1", async () => ({}));
      await server.adapter.start();
      await expect(send(req("1", "method1"))).resolves.toEqual({
        jsonrpc: "2.0",
        id: "1",
        result: {},
      });
    },
  );

  it.runIf(unix)(
    "leaves a live instance alone and fails to start",
    async () => {
      const first = createApp();
      first.server.addMethod("method1", async () => ({ from: "first" }));
      await first.adapter.start();

      const second = createApp();
      const error = await second.adapter.start().then(
        () => null,
        (e) => e,
      );
      expect(error?.code).toBe("EADDRINUSE");
      await second.adapter.stop();
      await expect(send(req("1", "method1"))).resolves.toEqual({
        jsonrpc: "2.0",
        id: "1",
        result: { from: "first" },
      });
    },
  );

  it.runIf(unix)("only lets the owner connect", async () => {
    const server = createApp();
    await server.adapter.start();
    expect(fs.statSync(socketPath).mode & 0o777).toBe(0o600);
  });
});
