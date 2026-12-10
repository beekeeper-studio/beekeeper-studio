import { JSONRPCErrorCode } from "json-rpc-2.0";
import { RpcClient } from "../src/RpcClient";
import { CancelError, CliError, RpcError, RpcErrorCode } from "../src/protocol";
import type { RequestContext } from "../src/protocol";
import { RpcServer } from "../src/RpcServer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("Basic RPC Tests", () => {
  let serverPort: MessagePort;
  let clientPort: MessagePort;
  let client: RpcClient;
  let server: RpcServer;

  beforeEach(() => {
    const channel = new MessageChannel();
    serverPort = channel.port1;
    clientPort = channel.port2;

    server = new RpcServer(serverPort);
    server.initialize();

    client = new RpcClient(clientPort);
  });

  afterEach(() => {
    serverPort.close();
    clientPort.close();
  });

  it("successfully replies to requests", async () => {
    server.onRequest("ping", () => "pong");
    await expect(client.request("ping")).resolves.toBe("pong");
  });

  it("cancels a request by id", async () => {
    server.onRequest("ping", () => {
      return new Promise((resolve) => {
        setTimeout(() => resolve("pong"), 10_000);
      });
    });

    const promise = client.request("ping", {}, { id: "id-123" });
    client.notify("$/cancelRequest", { id: "id-123" });
    await expect(promise).rejects.toBeInstanceOf(CancelError);
  });

  // The use case for this is when the process exits and there are
  // still running requests.
  it("cancels all requests", async () => {
    const resolvers = Promise.withResolvers<void>();
    let started = 0;
    server.onRequest("ping", () => {
      started++;
      return resolvers.promise;
    });

    const requests = [client.request("ping"), client.request("ping")];
    await vi.waitFor(() => expect(started).toBe(2));
    server.cancelAll("The window was closed.");

    await expect(requests[0]).rejects.toBeInstanceOf(CancelError);
    await expect(requests[0]).rejects.toThrow("The window was closed.");
    await expect(requests[1]).rejects.toBeInstanceOf(CancelError);
    await expect(requests[1]).rejects.toThrow("The window was closed.");
  });

  it("accepts a payload", async () => {
    server.onRequest(
      "greet",
      (payload: { name: string }) => `hello ${payload.name}`,
    );
    await expect(client.request("greet", { name: "bob" })).resolves.toBe(
      "hello bob",
    );
  });

  it("throws an error when a request is unknown", async () => {
    const pong = () => "pong";
    server.onRequest("ping", pong).dispose();

    const promise = client.request("ping");
    await expect(promise).rejects.toThrow('Unknown method "ping".');
    await expect(promise).rejects.toMatchObject({
      code: JSONRPCErrorCode.MethodNotFound,
    });
  });

  it("throws an error when a request fails", async () => {
    server.onRequest("ping", () => {
      throw "something broke";
    });
    const promise = client.request("ping");
    await expect(promise).rejects.toThrow("something broke");
  });

  it("throws a custom error", async () => {
    class PingError extends Error {
      code = "PING_FAILED";
    }

    server.onRequest("ping", () => {
      throw new PingError("ping failed");
    });

    const promise = client.request("ping");
    await expect(promise).rejects.toBeInstanceOf(RpcError);
    await expect(promise).rejects.toMatchObject({
      message: "ping failed",
      code: JSONRPCErrorCode.InternalError,
      data: { name: "Error", code: "PING_FAILED" },
    });
  });

  it("passes the request and a signal to the handler", async () => {
    server.onRequest("echo", (_args: unknown, context: RequestContext) => ({
      method: context.request?.method,
      aborted: context.signal.aborted,
    }));
    await expect(client.request("echo")).resolves.toEqual({
      method: "echo",
      aborted: false,
    });
  });

  it("can reply to multiple clients at once", async () => {
    const released = Promise.withResolvers<void>();
    server.onRequest("ping", async () => {
      await released.promise;
      return "pong";
    });
    const other = new RpcClient(clientPort);

    const replies = [client.request("ping"), other.request("ping")];
    released.resolve();

    await expect(Promise.all(replies)).resolves.toEqual(["pong", "pong"]);
  });

  it("runs beforeRequest hooks in order before the handler", async () => {
    const calls: string[] = [];
    const seen: { params: unknown; method: string }[] = [];
    server.on("beforeRequest", (params, context) => {
      seen.push({ params, method: context.request.method });
      calls.push("first");
    });
    server.on("beforeRequest", () => {
      calls.push("second");
    });
    server.onRequest("ping", () => {
      calls.push("handler");
      return "pong";
    });

    await expect(client.request("ping", { n: 1 })).resolves.toBe("pong");
    expect(calls).toEqual(["first", "second", "handler"]);
    expect(seen).toEqual([{ params: { n: 1 }, method: "ping" }]);
  });

  it("refuses the call when a beforeRequest hook throws, skipping everything after", async () => {
    const ran: string[] = [];
    server.on("beforeRequest", () => {
      throw new CliError("NOT_PERMITTED", "No.");
    });
    server.on("aroundRequest", (_args, _context, next) => {
      ran.push("around");
      return next();
    });
    server.onRequest("ping", () => {
      ran.push("handler");
      return "pong";
    });

    await expect(client.request("ping")).rejects.toMatchObject({
      code: "NOT_PERMITTED",
    });
    expect(ran).toEqual([]);
  });

  it("nests aroundRequest hooks with the first one outermost", async () => {
    const order: string[] = [];
    server.on("aroundRequest", async (_args, _context, next) => {
      order.push("outer in");
      const result = await next();
      order.push("outer out");
      return { wrapped: result };
    });
    server.on("aroundRequest", async (_args, _context, next) => {
      order.push("inner in");
      const result = await next();
      order.push("inner out");
      return result;
    });
    server.onRequest("ping", () => {
      order.push("handler");
      return "pong";
    });

    await expect(client.request("ping")).resolves.toEqual({ wrapped: "pong" });
    expect(order).toEqual([
      "outer in",
      "inner in",
      "handler",
      "inner out",
      "outer out",
    ]);
  });

  it("replies with the hint and details of an error", async () => {
    server.onRequest("ping", () => {
      throw new CliError("NOT_FOUND", "nope", {
        hint: "look elsewhere",
        details: { tried: 1 },
      });
    });
    const replies: unknown[] = [];
    clientPort.addEventListener("message", (event) => replies.push(event.data));

    await expect(client.request("ping")).rejects.toThrow("nope");
    expect(replies.at(-1)).toEqual({
      jsonrpc: "2.0",
      id: expect.any(String),
      error: {
        code: RpcErrorCode.CliError,
        message: "nope",
        data: {
          name: "CliError",
          code: "NOT_FOUND",
          hint: "look elsewhere",
          details: { tried: 1 },
        },
      },
    });
  });

  it("sends JSON-RPC 2.0 requests and responses", async () => {
    server.onRequest("ping", () => undefined);
    const toServer: unknown[] = [];
    const toClient: unknown[] = [];
    serverPort.addEventListener("message", (event) => toServer.push(event.data));
    clientPort.addEventListener("message", (event) => toClient.push(event.data));

    await expect(client.request("ping", undefined, { id: "id-1" })).resolves.toBeNull();
    await client.request("ping", { n: 1 }, { id: "id-2" });

    expect(toServer).toEqual([
      { jsonrpc: "2.0", id: "id-1", method: "ping" },
      { jsonrpc: "2.0", id: "id-2", method: "ping", params: { n: 1 } },
    ]);
    // A method that returns nothing still answers with a result, as JSON-RPC requires.
    expect(toClient).toEqual([
      { jsonrpc: "2.0", id: "id-1", result: null },
      { jsonrpc: "2.0", id: "id-2", result: null },
    ]);
  });

  it("ignores messages on the port that are not JSON-RPC requests", async () => {
    const handler = vi.fn(() => "pong");
    server.onRequest("ping", handler);
    const replies: unknown[] = [];
    clientPort.addEventListener("message", (event) => replies.push(event.data));

    // Other traffic shares the utility process's port, such as its own replies.
    clientPort.postMessage({ id: "123", type: "reply", data: "x" });
    clientPort.postMessage({ id: "124", method: "ping" });
    clientPort.postMessage({ jsonrpc: "2.0", id: "125", result: "x" });
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(handler).not.toHaveBeenCalled();
    expect(replies).toEqual([]);
  });

  it("runs the handler registered for a notification", async () => {
    const received = Promise.withResolvers<unknown>();
    server.onNotification("refresh", (args) => received.resolve(args));

    client.notify("refresh", { table: "users" });

    await expect(received.promise).resolves.toEqual({ table: "users" });
  });

  it("rejects with a CliError that keeps its code, hint and details", async () => {
    server.onRequest("ping", () => {
      throw new CliError("NOT_FOUND", "nope", {
        hint: "look elsewhere",
        details: { tried: 1 },
      });
    });

    const promise = client.request("ping");
    await expect(promise).rejects.toBeInstanceOf(CliError);
    await expect(promise).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: "nope",
      hint: "look elsewhere",
      details: { tried: 1 },
    });
  });

  it("internally add listener only when needed", async () => {
    const { resolve: pong, promise } = Promise.withResolvers<void>();
    server.onRequest("ping", () => promise);

    expect(client.getListenerCount()).toBe(0);
    const requests = [
      client.request("ping"),
      client.request("ping"),
      client.request("ping"),
    ];
    expect(client.getListenerCount()).toBe(3);

    pong();
    await Promise.all(requests);

    expect(client.getListenerCount()).toBe(0);
  });

  describe("invoke", () => {
    it("runs a request in this process through the hooks, posting nothing", async () => {
      const posted = vi.fn();
      clientPort.addEventListener("message", posted);
      const order: string[] = [];
      server.on("beforeRequest", (_args, context: RequestContext & { who?: string }) => {
        order.push("before");
        context.who = "agent";
      });
      server.on("aroundRequest", async (_args, _context, next) => {
        order.push("around");
        return { wrapped: await next() };
      });
      server.onRequest("ping", (args: { n: number }, context: RequestContext & { who?: string }) => {
        order.push("handler");
        return `pong ${args.n} for ${context.who}`;
      });

      await expect(
        server.invoke({ jsonrpc: "2.0", id: "in-1", method: "ping", params: { n: 1 } }),
      ).resolves.toEqual({ wrapped: "pong 1 for agent" });
      expect(order).toEqual(["before", "around", "handler"]);
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(posted).not.toHaveBeenCalled();
    });

    it("rejects with the error a hook or the handler throws", async () => {
      server.on("beforeRequest", (args: { token?: string }) => {
        if (!args?.token) {
          throw new CliError("NOT_APPROVED", "Needs a token.");
        }
      });
      server.onRequest("ping", () => {
        throw new CliError("NOT_FOUND", "nope", { hint: "look elsewhere" });
      });

      await expect(
        server.invoke({ jsonrpc: "2.0", id: "in-1", method: "ping", params: {} }),
      ).rejects.toMatchObject({ code: "NOT_APPROVED" });
      await expect(
        server.invoke({ jsonrpc: "2.0", id: "in-2", method: "ping", params: { token: "t" } }),
      ).rejects.toMatchObject({ code: "NOT_FOUND", hint: "look elsewhere" });
      await expect(
        server.invoke({ jsonrpc: "2.0", id: "in-3", method: "nope", params: { token: "t" } }),
      ).rejects.toThrow('Unknown method "nope".');
    });

    it("stops when the caller's signal aborts, even if the handler ignores it", async () => {
      const seen = Promise.withResolvers<AbortSignal>();
      server.onRequest("ping", (_args, context: RequestContext) => {
        seen.resolve(context.signal);
        return new Promise(() => {});
      });

      const controller = new AbortController();
      const promise = server.invoke(
        { jsonrpc: "2.0", id: "in-1", method: "ping", params: {} },
        { signal: controller.signal },
      );
      const signal = await seen.promise;
      controller.abort();
      await expect(promise).rejects.toBeInstanceOf(CancelError);
      expect(signal.aborted).toBe(true);
    });

    it("can be cancelled by id, like a request from the port", async () => {
      const started = Promise.withResolvers<void>();
      server.onRequest("ping", () => {
        started.resolve();
        return new Promise(() => {});
      });

      const promise = server.invoke({ jsonrpc: "2.0", id: "in-1", method: "ping", params: {} });
      await started.promise;
      server.cancel("in-1");
      await expect(promise).rejects.toBeInstanceOf(CancelError);
    });

    it("doesn't run the handler when the signal is already aborted", async () => {
      const handler = vi.fn(() => "pong");
      server.onRequest("ping", handler);

      await expect(
        server.invoke(
          { jsonrpc: "2.0", id: "in-1", method: "ping", params: {} },
          { signal: AbortSignal.abort() },
        ),
      ).rejects.toBeInstanceOf(CancelError);
      expect(handler).not.toHaveBeenCalled();
    });
  });
});
