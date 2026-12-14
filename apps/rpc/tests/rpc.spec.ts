import { JSONRPCErrorCode, JSONRPCErrorException } from "json-rpc-2.0";
import { RpcClient } from "../src/RpcClient";
import { RpcErrorCode } from "../src/protocol";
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

    client = new RpcClient(clientPort);
  });

  afterEach(() => {
    serverPort.close();
    clientPort.close();
  });

  describe("Requests", () => {
    it("replies to a client", async () => {
      server.addMethod("ping", () => "pong");
      await expect(client.request("ping")).resolves.toBe("pong");
    });

    it("replies to multiple clients at once", async () => {
      const { promise, resolve } = Promise.withResolvers<void>();
      const client2 = new RpcClient(clientPort);

      server.addMethod("ping", async () => {
        await promise;
        return "pong";
      });

      const replies = [client.request("ping"), client2.request("ping")];

      resolve();

      await expect(Promise.all(replies)).resolves.toEqual(["pong", "pong"]);
    });

    it("accepts params", async () => {
      const method = vi.fn();
      const params = { pong: "pong" };

      server.addMethod("ping", method);
      await client.request("ping", params);
      expect(method).toHaveBeenCalledWith(params, expect.anything());
    });

    it("fills {name} in the method from the params", async () => {
      server.addMethod("tab/{tabId}/run", () => "tab 1", {
        values: { tabId: 1 },
      });
      server.addMethod("tab/{tabId}/run", () => "tab 2", {
        values: { tabId: 2 },
      });
      await expect(client.request("tab/{tabId}/run", { tabId: 2 })).resolves.toBe(
        "tab 2",
      );
    });

    it("stops handling a filled method once disposed", async () => {
      const registration = server.addMethod("tab/{tabId}/run", () => "ran", {
        values: { tabId: 1 },
      });
      registration.dispose();
      await expect(
        client.request("tab/{tabId}/run", { tabId: 1 }),
      ).rejects.toThrow('Unknown method "tab/1/run".');
    });
  });

  describe("Batches", () => {
    it("answers a batch with an array even when one response is left", async () => {
      const onClientMessage = vi.fn();

      server.addMethod("ping", () => "pong");
      server.addMethod("note", vi.fn());
      clientPort.addEventListener("message", onClientMessage);

      clientPort.postMessage([
        { jsonrpc: "2.0", id: 1, method: "ping" },
        { jsonrpc: "2.0", method: "note" },
      ]);
      await vi.waitFor(() => expect(onClientMessage).toHaveBeenCalled());

      expect(onClientMessage.mock.calls[0][0].data).toEqual([
        { jsonrpc: "2.0", id: 1, result: "pong" },
      ]);
    });

    it("rejects a request whose id is already running", async () => {
      const onClientMessage = vi.fn();

      server.addMethod("ping", () => "pong");
      clientPort.addEventListener("message", onClientMessage);

      clientPort.postMessage([
        { jsonrpc: "2.0", id: "a", method: "ping" },
        { jsonrpc: "2.0", id: "a", method: "ping" },
      ]);
      await vi.waitFor(() => expect(onClientMessage).toHaveBeenCalled());

      expect(onClientMessage.mock.calls[0][0].data).toEqual([
        { jsonrpc: "2.0", id: "a", result: "pong" },
        {
          jsonrpc: "2.0",
          id: "a",
          error: {
            code: JSONRPCErrorCode.InvalidRequest,
            message: 'A request with id "a" is already running.',
          },
        },
      ]);
    });
  });

  describe("Errors", () => {
    it("throws when a request is unknown", async () => {
      await expect(client.request("unknown")).rejects.toMatchObject({
        code: JSONRPCErrorCode.MethodNotFound,
      });
    });

    it("throws JSONRPCErrorException with its code and data", async () => {
      const handler = vi.fn();
      const data = { hint: "look elsewhere", details: { tried: 1 } };
      const error = new JSONRPCErrorException("nope", -32000, data);

      server.on("beforeReceive", (context) => {
        if (context.request.method === "beforeReceive") throw error;
      });
      server.on("beforeInvocation", (_params, context) => {
        if (context.request.method === "beforeInvocation") throw error;
      });

      server.addMethod("beforeReceive", handler);
      server.addMethod("beforeInvocation", handler);
      server.addMethod("method", () => {
        throw error;
      });

      const beforeReceive = client.request("beforeReceive");
      const beforeInvocation = client.request("beforeInvocation");
      const method = client.request("method");

      const expected = { code: -32000, message: "nope", data };

      await expect(beforeReceive).rejects.toBeInstanceOf(JSONRPCErrorException);
      await expect(beforeReceive).rejects.toMatchObject(expected);
      await expect(beforeInvocation).rejects.toBeInstanceOf(
        JSONRPCErrorException,
      );
      await expect(beforeInvocation).rejects.toMatchObject(expected);
      await expect(method).rejects.toBeInstanceOf(JSONRPCErrorException);
      await expect(method).rejects.toMatchObject(expected);
      expect(handler).not.toHaveBeenCalled();
    });

    it("throws internal error if it's not JSONRPCErrorException", async () => {
      const handler = vi.fn();
      const error = "something broke";

      server.on("beforeReceive", (context) => {
        if (context.request.method === "beforeReceive") throw error;
      });
      server.on("beforeInvocation", (_params, context) => {
        if (context.request.method === "beforeInvocation") throw error;
      });

      server.addMethod("beforeReceive", handler);
      server.addMethod("beforeInvocation", handler);
      server.addMethod("method", () => {
        throw error;
      });

      const beforeReceive = client.request("beforeReceive");
      const beforeInvocation = client.request("beforeInvocation");
      const method = client.request("method");

      const expected = {
        code: JSONRPCErrorCode.InternalError,
        message: "something broke",
      };

      await expect(beforeReceive).rejects.toBeInstanceOf(JSONRPCErrorException);
      await expect(beforeReceive).rejects.toMatchObject(expected);
      await expect(beforeInvocation).rejects.toBeInstanceOf(
        JSONRPCErrorException,
      );
      await expect(beforeInvocation).rejects.toMatchObject(expected);
      await expect(method).rejects.toBeInstanceOf(JSONRPCErrorException);
      await expect(method).rejects.toMatchObject(expected);
      expect(handler).not.toHaveBeenCalled();
    });
  });

  describe("Cancels", () => {
    it("can cancel a request by id", async () => {
      server.addMethod("ping", () => {
        return new Promise((resolve) => {
          setTimeout(() => resolve("pong"), 10_000);
        });
      });

      const promise = client.request("ping", {}, { id: "id-123" });
      client.notify("$/cancelRequest", { id: "id-123" });
      await expect(promise).rejects.toMatchObject({
        code: RpcErrorCode.RequestCancelled,
      });
    });

    // The use case for this is when the process exits and there are
    // still running requests.
    it("can cancel all requests at once", async () => {
      const resolvers = Promise.withResolvers<void>();
      let started = 0;
      server.addMethod("ping", () => {
        started++;
        return resolvers.promise;
      });

      const requests = [client.request("ping"), client.request("ping")];
      await vi.waitFor(() => expect(started).toBe(2));
      server.cancelAll("The window was closed.");

      await expect(requests[0]).rejects.toMatchObject({
        code: RpcErrorCode.RequestCancelled,
      });
      await expect(requests[0]).rejects.toThrow("The window was closed.");
      await expect(requests[1]).rejects.toMatchObject({
        code: RpcErrorCode.RequestCancelled,
      });
      await expect(requests[1]).rejects.toThrow("The window was closed.");
    });

    it("stops when the caller's signal aborts, even if the handler ignores it", async () => {
      const seen = Promise.withResolvers<AbortSignal>();
      server.addMethod("ping", (_args, context: RequestContext) => {
        seen.resolve(context.signal);
        return new Promise(() => {});
      });

      const controller = new AbortController();
      const promise = server.handleRequest(
        { jsonrpc: "2.0", id: "in-1", method: "ping", params: {} },
        { signal: controller.signal },
      );
      const signal = await seen.promise;
      controller.abort();
      await expect(promise).resolves.toMatchObject({
        error: { code: RpcErrorCode.RequestCancelled },
      });
      expect(signal.aborted).toBe(true);
    });

    it("doesn't run the handler when the signal is already aborted", async () => {
      const handler = vi.fn(() => "pong");
      server.addMethod("ping", handler);

      await expect(
        server.handleRequest(
          { jsonrpc: "2.0", id: "in-1", method: "ping", params: {} },
          { signal: AbortSignal.abort() },
        ),
      ).resolves.toMatchObject({
        error: { code: RpcErrorCode.RequestCancelled },
      });
      expect(handler).not.toHaveBeenCalled();
    });
  });

  describe("Hooks", () => {
    it("runs the hooks in order for a request and a notification", async () => {
      const notified = Promise.withResolvers<void>();
      const beforeReceive1 = vi.fn();
      const beforeReceive2 = vi.fn();
      const beforeInvocation1 = vi.fn();
      const beforeInvocation2 = vi.fn();
      const handler = vi.fn((_params: unknown) => "done");
      const afterReceive1 = vi.fn();
      const afterReceive2 = vi.fn((_context, response) => {
        if (response === null) {
          notified.resolve();
        }
      });
      server.on("beforeReceive", beforeReceive1);
      server.on("beforeReceive", beforeReceive2);
      server.on("beforeInvocation", beforeInvocation1);
      server.on("beforeInvocation", beforeInvocation2);
      server.on("afterReceive", afterReceive1);
      server.on("afterReceive", afterReceive2);
      server.addMethod("test", handler);

      await client.request("test", { test: "r-test" });
      client.notify("test", { test: "n-test" });
      await notified.promise;

      const hooks = [
        beforeReceive1,
        beforeReceive2,
        beforeInvocation1,
        beforeInvocation2,
        handler,
        afterReceive1,
        afterReceive2,
      ];
      const requestOrder = hooks.map(
        (hook) => hook.mock.invocationCallOrder[0],
      );
      const notificationOrder = hooks.map(
        (hook) => hook.mock.invocationCallOrder[1],
      );
      expect(requestOrder).toEqual([...requestOrder].sort((a, b) => a - b));
      expect(notificationOrder).toEqual(
        [...notificationOrder].sort((a, b) => a - b),
      );
      expect(handler.mock.calls[0][0]).toEqual({ test: "r-test" });
      expect(handler.mock.calls[1][0]).toEqual({ test: "n-test" });
      expect(beforeInvocation1).toHaveBeenNthCalledWith(
        1,
        { test: "r-test" },
        expect.objectContaining({
          request: expect.objectContaining({ method: "test" }),
        }),
      );
      expect(afterReceive2.mock.calls[0][1]).toMatchObject({ result: "done" });
      expect(afterReceive2.mock.calls[1][1]).toBeNull();
    });

    it("shares the context between hooks and the handler", async () => {
      server.on("beforeInvocation", (_args, context) => {
        // @ts-expect-error
        context.who = "agent";
      });
      const handler = vi.fn();
      server.addMethod("ping", handler);

      await client.request("ping");

      expect(handler).toHaveBeenCalledWith(
        undefined,
        expect.objectContaining({ who: "agent" }),
      );
    });
  });

  describe("Format", () => {
    it("requests and responses", async () => {
      server.addMethod("ping", vi.fn());

      const onServerMessage = vi.fn();
      const onClientMessage = vi.fn();

      serverPort.addEventListener("message", onServerMessage);
      clientPort.addEventListener("message", onClientMessage);

      await expect(
        client.request("ping", undefined, { id: "id-1" }),
      ).resolves.toBeNull();
      await client.request("ping", { n: 1 }, { id: "id-2" });

      expect(onServerMessage.mock.calls.map((call) => call[0].data)).toEqual([
        { jsonrpc: "2.0", id: "id-1", method: "ping" },
        { jsonrpc: "2.0", id: "id-2", method: "ping", params: { n: 1 } },
      ]);
      // A method that returns nothing still answers with a result, as JSON-RPC requires.
      expect(onClientMessage.mock.calls.map((call) => call[0].data)).toEqual([
        { jsonrpc: "2.0", id: "id-1", result: null },
        { jsonrpc: "2.0", id: "id-2", result: null },
      ]);
    });

    it("ignores messages on the port that are not JSON-RPC requests", async () => {
      const handler = vi.fn(() => "pong");

      server.addMethod("ping", handler);

      const replies: unknown[] = [];
      clientPort.addEventListener("message", (event) =>
        replies.push(event.data),
      );

      // Other traffic shares the utility process's port, such as its own replies.
      clientPort.postMessage({ id: "123", type: "reply", data: "x" });
      clientPort.postMessage({ id: "124", method: "ping" });
      clientPort.postMessage({ jsonrpc: "2.0", id: "125", result: "x" });
      await new Promise((resolve) => setTimeout(resolve, 20));

      expect(handler).not.toHaveBeenCalled();
      expect(replies).toEqual([]);
    });
  });
});
