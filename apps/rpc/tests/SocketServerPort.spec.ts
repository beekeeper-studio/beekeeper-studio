import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { JSONRPCErrorCode } from "json-rpc-2.0";
import fs from "fs";
import net from "net";
import os from "os";
import path from "path";
import {
  RequestHandledEvent,
  SocketServerPort,
  SocketServerPortError,
  SocketServerPortOptions,
} from "../src/SocketServerPort";
import { RpcServer } from "../src/RpcServer";
import { CliError, RpcErrorCode } from "../src/protocol";
import type { RequestContext } from "../src/protocol";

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
  server.initialize();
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

function error(id: string | number | null, code: number, message: string, data?: object) {
  return { jsonrpc: "2.0", id, error: data ? { code, message, data } : { code, message } };
}

describe("SocketServerPort", () => {
  it("answers each registered method and turns errors into error responses", async () => {
    const port = new SocketServerPort({ socketPath, logger: quiet });
    adapters.push(port);
    const server = new RpcServer(port);
    server.initialize();
    server.onRequest("method1", () => ({ big: BigInt("9007199254740993")}) );
    server.onRequest("method2", () => {
      throw new CliError("NOT_FOUND", "nope", { hint: "look elsewhere" });
    });
    server.onRequest("method3", () => {
      throw new Error("boom");
    });
    await port.start();

    await expect(
      sendRawString('{"jsonrpc":"2.0","id":"1","method":"method1","params":{}}\n'),
    ).resolves.toBe(
      '{"jsonrpc":"2.0","id":"1","result":{"big":"9007199254740993"}}\n',
    );
    await expect(
      sendRawString('{"jsonrpc":"2.0","id":2,"method":"method2"}\n'),
    ).resolves.toBe(
      '{"jsonrpc":"2.0","id":2,"error":{"code":-32000,"message":"nope",' +
      '"data":{"name":"CliError","code":"NOT_FOUND","hint":"look elsewhere"}}}\n',
    );
    await expect(
      sendRawString('{"jsonrpc":"2.0","id":"3","method":"method3","params":{}}\n'),
    ).resolves.toBe(
      '{"jsonrpc":"2.0","id":"3","error":{"code":-32603,"message":"boom",' +
      '"data":{"name":"Error"}}}\n',
    );
  });

  it("answers a method that is not registered with method not found", async () => {
    const server = createApp();
    server.server.onRequest("method1", async () => ({}));
    await server.adapter.start();

    for (const method of ["missing", "toString", "__proto__"]) {
      await expect(send(req("1", method, {}))).resolves.toEqual(
        error("1", JSONRPCErrorCode.MethodNotFound, `Unknown method "${method}".`, {
          name: "UnknownMethodError",
        }),
      );
    }
  });

  it("answers text that is not JSON with a parse error and no request", async () => {
    const server = createApp();
    const events: RequestHandledEvent[] = [];
    server.adapter.on("requestHandled", (event) => events.push(event));
    await server.adapter.start();

    await expect(sendRawString("not json\n")).resolves.toBe(
      JSON.stringify(
        error(null, JSONRPCErrorCode.ParseError, "Parse error: expected one JSON-RPC message per line."),
      ) + "\n",
    );
    expect(events).toHaveLength(1);
    expect(events[0].request).toBeNull();
  });

  it.each([
    [{ id: "1", method: "method1" }, "1", '"jsonrpc" must be "2.0"'],
    [{ jsonrpc: "1.0", id: "1", method: "method1" }, "1", '"jsonrpc" must be "2.0"'],
    [{ jsonrpc: "2.0", id: "1" }, "1", '"method" must be a string'],
    [{ jsonrpc: "2.0", id: { x: 1 }, method: "method1" }, null, '"id" must be a string, a number or null'],
    [{ jsonrpc: "2.0", id: 7, method: "method1", params: "x" }, 7, '"params" must be an object or an array'],
    [42, null, "expected a request object"],
  ])("answers an invalid request %j", async (message, id, reason) => {
    const server = createApp();
    server.server.onRequest("method1", async () => ({}));
    await server.adapter.start();

    await expect(send(message as object)).resolves.toEqual(
      error(id, JSONRPCErrorCode.InvalidRequest, `Invalid request: ${reason}.`),
    );
  });

  it("answers a request with a numeric or null id", async () => {
    const server = createApp();
    server.server.onRequest("method1", async () => "ok");
    await server.adapter.start();

    await expect(send(req(7, "method1"))).resolves.toEqual({ jsonrpc: "2.0", id: 7, result: "ok" });
    await expect(send(req(null, "method1"))).resolves.toEqual({ jsonrpc: "2.0", id: null, result: "ok" });
  });

  it("answers a client that half-closes without a trailing newline", async () => {
    const server = createApp();
    server.server.onRequest("method1", async () => ({ pong: true }));
    await server.adapter.start();

    await expect(
      sendRawString(JSON.stringify(req("1", "method1")), { end: true }),
    ).resolves.toBe(
      JSON.stringify({ jsonrpc: "2.0", id: "1", result: { pong: true } }) + "\n",
    );
  });

  it("rejects an oversized request before its line ends", async () => {
    const server = createApp({ maxRequestBytes: 64 });
    let called = false;
    server.server.onRequest("method1", async () => {
      called = true;
      return {};
    });
    await server.adapter.start();

    await expect(
      send(req("1", "method1", { sql: "x".repeat(200) })),
    ).resolves.toEqual(
      error(null, JSONRPCErrorCode.InvalidRequest, "Request is larger than 64 bytes."),
    );
    expect(called).toBe(false);
  });

  it("keeps answering after an observer throws", async () => {
    const server = createApp();
    server.server.onRequest("method1", async () => ({}));
    server.adapter.on("requestHandled", () => {
      throw new Error("audit log broke");
    });
    await server.adapter.start();

    const ok = { jsonrpc: "2.0", id: "1", result: {} };
    await expect(send(req("1", "method1"))).resolves.toEqual(ok);
    await expect(send(req("1", "method1"))).resolves.toEqual(ok);
  });

  it("tells a running method when its caller hangs up", async () => {
    const server = createApp();
    const hungUp = new Promise<void>((resolve) => {
      server.server.onRequest("method1", async (_params: unknown, context: RequestContext) => {
        await new Promise((done) =>
          context.signal.addEventListener("abort", done),
        );
        resolve();
        return {};
      });
    });
    await server.adapter.start();

    const socket = net.createConnection(socketPath);
    socket.on("connect", () => {
      socket.write(JSON.stringify(req("1", "method1")) + "\n");
      setTimeout(() => socket.destroy(), 20);
    });
    await hungUp;
  });

  it("cancels a running request on a $/cancelRequest notification", async () => {
    const server = createApp();
    server.server.onRequest("method1", () => new Promise(() => { }));
    await server.adapter.start();

    const response = send(req("id-123", "method1"));
    await new Promise((resolve) => setTimeout(resolve, 20));
    const notification = {
      jsonrpc: "2.0",
      method: "$/cancelRequest",
      params: { id: "id-123" },
    };
    // A notification gets nothing back.
    await expect(sendRawString(JSON.stringify(notification) + "\n")).resolves.toBe("");

    await expect(response).resolves.toEqual(
      error("id-123", RpcErrorCode.RequestCancelled, "The request was cancelled.", {
        name: "CancelError",
      }),
    );
  });

  it("rejects a request whose id is already running", async () => {
    const app = createApp();
    app.server.onRequest("method1", () => new Promise(() => {}));
    await app.adapter.start();

    // Raw, because this request never gets a reply: parsing the empty text
    // left when the server stops would be an unhandled rejection
    sendRawString(JSON.stringify(req("id-123", "method1")) + "\n");
    await new Promise((resolve) => setTimeout(resolve, 20));
    await expect(send(req("id-123", "method1"))).resolves.toEqual(
      error("id-123", JSONRPCErrorCode.InvalidRequest, 'A request with id "id-123" is already running.'),
    );
  });

  describe("batches", () => {
    it("answers every request in a batch with one array, and nothing for notifications", async () => {
      const app = createApp();
      const notified: unknown[] = [];
      app.server.onRequest("slow", async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
        return "slow";
      });
      app.server.onRequest("fast", async () => "fast");
      app.server.onNotification("note", (params) => notified.push(params));
      await app.adapter.start();

      const batch = [
        req(1, "slow"),
        { jsonrpc: "2.0", method: "note", params: { n: 1 } },
        req(2, "fast"),
        { foo: "bar" },
        req(3, "missing"),
      ];
      const responses = (await send(batch)) as { id: unknown }[];

      // Responses come in any order; JSON-RPC matches them by id.
      expect(responses).toHaveLength(4);
      expect(responses).toEqual(
        expect.arrayContaining([
          { jsonrpc: "2.0", id: 1, result: "slow" },
          { jsonrpc: "2.0", id: 2, result: "fast" },
          error(null, JSONRPCErrorCode.InvalidRequest, 'Invalid request: "jsonrpc" must be "2.0".'),
          error(3, JSONRPCErrorCode.MethodNotFound, 'Unknown method "missing".', {
            name: "UnknownMethodError",
          }),
        ]),
      );
      expect(notified).toEqual([{ n: 1 }]);
    });

    it("sends nothing back for a batch of notifications", async () => {
      const app = createApp();
      const notified = Promise.withResolvers<unknown>();
      app.server.onNotification("note", (params) => notified.resolve(params));
      await app.adapter.start();

      const batch = [{ jsonrpc: "2.0", method: "note", params: { n: 1 } }];
      await expect(sendRawString(JSON.stringify(batch) + "\n")).resolves.toBe("");
      await expect(notified.promise).resolves.toEqual({ n: 1 });
    });

    it("answers an empty batch with one invalid request error", async () => {
      const app = createApp();
      await app.adapter.start();

      await expect(send([])).resolves.toEqual(
        error(null, JSONRPCErrorCode.InvalidRequest, "Invalid request: the batch is empty."),
      );
    });

    it("rejects a repeated id within a batch", async () => {
      const app = createApp();
      app.server.onRequest("method1", async () => "ok");
      await app.adapter.start();

      await expect(send([req("a", "method1"), req("a", "method1")])).resolves.toEqual(
        expect.arrayContaining([
          { jsonrpc: "2.0", id: "a", result: "ok" },
          error("a", JSONRPCErrorCode.InvalidRequest, 'A request with id "a" is already running.'),
        ]),
      );
    });
  });

  describe("streams", () => {
    const opening =
      '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}\n' +
      '{"jsonrpc":"2.0","method":"notifications/initialized"}\n';
    const isInitialize = (message: { method: string }) =>
      message.method === "initialize";

    it("hands the connection to the stream handler with what was read", async () => {
      const server = createApp();
      server.server.onRequest("method1", async () => ({ ok: true }));
      const streams: string[] = [];
      server.adapter.onStream(isInitialize, (socket, received) => {
        streams.push(received);
        socket.on("data", (chunk) => socket.end(`echo ${chunk}`));
        socket.resume();
        socket.write("hello\n");
      });
      await server.adapter.start();

      const received = await new Promise<string>((resolve, reject) => {
        const socket = net.createConnection(socketPath);
        let text = "";
        socket.setEncoding("utf8");
        socket.on("data", (chunk: string) => {
          text += chunk;
          if (text === "hello\n") socket.write("more\n");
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

    it("answers the first message itself when no stream handler takes it", async () => {
      const server = createApp();
      server.adapter.onStream(isInitialize, () => {
        throw new Error("not called");
      }).dispose();
      await server.adapter.start();

      await expect(send(req(1, "initialize", {}))).resolves.toEqual(
        error(1, JSONRPCErrorCode.MethodNotFound, 'Unknown method "initialize".', {
          name: "UnknownMethodError",
        }),
      );
    });

    it("closes handed-off connections on stop", async () => {
      const server = createApp();
      const handedOff = Promise.withResolvers<void>();
      server.adapter.onStream(isInitialize, (socket) => {
        socket.resume();
        handedOff.resolve();
      });
      await server.adapter.start();

      const closed = sendRawString(opening);
      await handedOff.promise;
      await server.adapter.stop();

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
      server.server.onRequest("method1", async () => ({}));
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
      first.server.onRequest("method1", async () => ({ from: "first" }));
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
