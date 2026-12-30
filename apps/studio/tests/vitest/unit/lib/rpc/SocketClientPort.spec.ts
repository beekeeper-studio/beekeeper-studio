// @vitest-environment node
import { describe, it, expect, afterEach, vi } from "vitest";
import {
  JSONRPCErrorCode,
  JSONRPCErrorException,
  type JSONRPCRequest,
} from "json-rpc-2.0";
import fs from "fs";
import net from "net";
import os from "os";
import path from "path";
import { RpcClient } from "@/lib/rpc/RpcClient";
import { SocketClientPort } from "@/lib/rpc/SocketClientPort";
import { RpcErrorCode, isConnectError } from "@/lib/rpc/protocol";

let server: net.Server | null = null;
let dir: string | null = null;

/** Starts a socket server that answers each line with `answer(message)`. */
async function startApp(
  answer: (message: JSONRPCRequest, socket: net.Socket) => void,
): Promise<string> {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "bks-rpc-port-"));
  const socketPath = path.join(dir, "rpc.sock");
  server = net.createServer((socket) => {
    socket.once("data", (chunk) => {
      answer(JSON.parse(chunk.toString()), socket);
    });
  });
  await new Promise<void>((resolve) => server!.listen(socketPath, resolve));
  return socketPath;
}

function respond(socket: net.Socket, input: unknown): void {
  socket.end(JSON.stringify(input) + "\n");
}

afterEach(async () => {
  await new Promise<void>((resolve) =>
    server ? server.close(() => resolve()) : resolve(),
  );
  if (dir) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  server = null;
  dir = null;
});

describe("SocketClientPort", () => {
  it("sends a request and receives a reply", async () => {
    const received: JSONRPCRequest[] = [];
    const socketPath = await startApp((message, socket) => {
      received.push(message);
      const id = (message as { id: string }).id;
      respond(socket, { jsonrpc: "2.0", id, result: "pong" });
    });
    const client = new RpcClient(new SocketClientPort(socketPath));

    await expect(client.request("ping", { n: 1 })).resolves.toBe("pong");
    expect(received[0]).toEqual({
      jsonrpc: "2.0",
      id: expect.any(String),
      method: "ping",
      params: { n: 1 },
    });
  });

  it("sends a notification on its own connection", async () => {
    const received = Promise.withResolvers<JSONRPCRequest>();
    const socketPath = await startApp((message, socket) => {
      received.resolve(message);
      socket.end();
    });
    const client = new RpcClient(new SocketClientPort(socketPath));

    client.notify("$/cancelRequest", { id: "id-123" });
    await expect(received.promise).resolves.toEqual({
      jsonrpc: "2.0",
      method: "$/cancelRequest",
      params: { id: "id-123" },
    });
  });

  it("rejects with the socket's code when the app is not running", async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "bks-rpc-port-"));
    const socketPath = path.join(dir, "missing.sock");
    const client = new RpcClient(new SocketClientPort(socketPath));

    await expect(client.request("ping")).rejects.toMatchObject({
      code: RpcErrorCode.TransportError,
      data: { code: "ENOENT" },
    });
  });

  it("calls onConnectError when the app is not running", async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "bks-rpc-port-"));
    const socketPath = path.join(dir, "missing.sock");
    const onConnectError = vi.fn();
    const client = new RpcClient(new SocketClientPort(socketPath), {
      onConnectError,
    });

    const error = await client.request("ping").catch((e) => e);
    expect(isConnectError(error)).toBe(true);
    expect(onConnectError).toHaveBeenCalledWith(error);
  });

  it("rejects with a transport error when the app closes without replying", async () => {
    const socketPath = await startApp((_message, socket) => socket.end());
    const client = new RpcClient(new SocketClientPort(socketPath));

    const promise = client.request("ping");
    await expect(promise).rejects.toBeInstanceOf(JSONRPCErrorException);
    await expect(promise).rejects.toMatchObject({
      code: RpcErrorCode.TransportError,
      message: "Beekeeper Studio closed the connection without replying.",
    });
  });

  it("rejects when the reply is not for this request", async () => {
    const socketPath = await startApp((_message, socket) => {
      respond(socket, { jsonrpc: "2.0", id: "someone-else", result: "pong" });
    });
    const client = new RpcClient(new SocketClientPort(socketPath));

    await expect(client.request("ping")).rejects.toThrow(
      "Beekeeper Studio sent a reply to another request.",
    );
  });

  it("rejects when the reply is not a JSON-RPC response", async () => {
    const socketPath = await startApp((message, socket) => {
      const id = (message as { id: string }).id;
      respond(socket, { id, type: "reply", data: "pong" });
    });
    const client = new RpcClient(new SocketClientPort(socketPath));

    await expect(client.request("ping")).rejects.toThrow(
      "Beekeeper Studio sent an unexpected reply.",
    );
  });

  it("takes an error with a null id as the answer to its request", async () => {
    const socketPath = await startApp((_message, socket) => {
      respond(socket, {
        jsonrpc: "2.0",
        id: null,
        error: { code: JSONRPCErrorCode.ParseError, message: "Parse error" },
      });
    });
    const client = new RpcClient(new SocketClientPort(socketPath));

    await expect(client.request("ping")).rejects.toMatchObject({
      code: JSONRPCErrorCode.ParseError,
      message: "Parse error",
    });
  });

  it("rejects when the reply is not JSON", async () => {
    const socketPath = await startApp((_message, socket) => {
      socket.end("not json\n");
    });
    const client = new RpcClient(new SocketClientPort(socketPath));

    await expect(client.request("ping")).rejects.toThrow(
      "Beekeeper Studio sent a reply that is not valid JSON.",
    );
  });
});
