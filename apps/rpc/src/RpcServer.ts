import {
  JSONRPC,
  JSONRPCErrorCode,
  JSONRPCErrorException,
  createJSONRPCErrorResponse,
  JSONRPCServer,
  JSONRPCSuccessResponse,
  type JSONRPCErrorResponse,
  type JSONRPCID,
  type JSONRPCRequest,
  type JSONRPCServerMiddlewareNext,
  type JSONRPCResponse,
} from "json-rpc-2.0";
import type { ZodObject, ZodType } from "zod";
import {
  CLIENT_INFO_META_KEY,
  McpServer,
  type CallToolResult,
  type ServerContext,
} from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import {
  SocketServerTransport,
  describeError,
  type McpOptions,
  type McpTool,
} from "./mcp";
import {
  SocketServerPort,
  serializeBigInt,
  type Logger,
  type StreamEvent,
} from "./SocketServerPort";
import {
  RpcErrorCode,
  expandMethod,
  isErrorResponse,
  isMessage,
} from "./protocol";
import type {
  Disposable,
  ErrorData,
  RequestContext,
  Method,
  Port,
} from "./protocol";

/** The error response for a request whose method threw `e`. */
export function errorResponse(id: JSONRPCID, e: any): JSONRPCErrorResponse {
  if (e instanceof JSONRPCErrorException) {
    return createJSONRPCErrorResponse(id, e.code, e.message, e.data);
  }
  const data: ErrorData = {};
  if (typeof e?.name === "string") data.name = e.name;
  if (typeof e?.code === "string" || typeof e?.code === "number") {
    data.code = String(e.code);
  }
  if (typeof e?.hint === "string") data.hint = e.hint;
  if (e?.details !== undefined) data.details = e.details;
  return createJSONRPCErrorResponse(
    id,
    JSONRPCErrorCode.InternalError,
    e?.message ?? String(e),
    data,
  );
}

export interface RpcServerHooks {
  onRequest: (context: RequestContext) => Promise<void> | void;
  beforeValidation: (
    params: unknown,
    context: RequestContext,
  ) => Promise<void> | void;
  afterRequest: (
    context: RequestContext,
    response: JSONRPCResponse | null,
  ) => Promise<void> | void;
  /** An MCP client disconnected. */
  mcpClosed: (mcpId: string) => void;
}

interface ServerParams {
  signal?: AbortSignal;
  /** Added to the context that hooks and the handler get. Nothing a caller sends ends up here. */
  context?: object;
}

interface RespondOptions extends ServerParams {
  context: RequestContext;
  controller: AbortController;
}

type Reply = (response: JSONRPCResponse | JSONRPCResponse[] | null) => void;

export interface RpcServerOptions {
  /** Serves the methods that have an `mcpTool` to MCP clients, when the port is a SocketServerPort. */
  mcp?: McpOptions;
  /** @default the console */
  logger?: Logger;
}

export interface AddMethodOptions<Params> {
  paramsSchema?: ZodObject & ZodType<Params>;
  mcpTool?: McpTool;
  /** Fills each `{name}` in the method, such as `{ tabId: 3 }`. */
  values?: Partial<Params>;
}

/** Handles requests from RpcClient over a message port. */
export class RpcServer<
  MethodMap extends Record<keyof MethodMap, Method> = Record<string, Method>,
> {
  private readonly handlers = new Map<string, MethodMap[keyof MethodMap]>();
  protected readonly paramsSchemas = new Map<string, ZodObject | undefined>();
  private readonly tools = new Map<string, McpTool>();
  private readonly runningRequests = new Map<JSONRPCID, AbortController>();
  protected readonly log: Logger;
  private readonly hooks: {
    [K in keyof RpcServerHooks]: RpcServerHooks[K][];
  } = {
    onRequest: [],
    beforeValidation: [],
    afterRequest: [],
    mcpClosed: [],
  };

  private readonly server = new JSONRPCServer<ServerParams>({
    errorListener() {
      // ignore
    },
  });

  private port?: Port;

  constructor(
    port?: Port,
    private readonly options: RpcServerOptions = {},
  ) {
    this.log = options.logger ?? console;
    this.handleMessage = this.handleMessage.bind(this);
    this.respond = this.respond.bind(this);
    this.receiveRequest = this.receiveRequest.bind(this);
    this.postResponse = this.postResponse.bind(this);
    this.handleStreamForMcp = this.handleStreamForMcp.bind(this);

    this.server.applyMiddleware(this.receiveRequest);
    this.server.mapErrorToJSONRPCErrorResponse = errorResponse;
    // The library types this hook with its own generic, not the server's ServerParams
    this.server.handleMethodNotFound = this.respond as any;
    if (port) {
      this.attach(port);
    }
  }

  attach(port: Port): void {
    this.port = port;
    if ("addEventListener" in port) {
      port.addEventListener("message", this.handleMessage);
    } else {
      port.on("message", this.handleMessage);
    }
    if (this.options.mcp && this.port instanceof SocketServerPort) {
      this.port.on("stream", this.handleStreamForMcp);
    }
  }

  /** Serves MCP on a connection whose first request is for none of these methods, such as an MCP client's `initialize`. */
  private handleStreamForMcp(event: StreamEvent): void {
    const { message, socket, received } = event;
    if (
      !("id" in message) ||
      this.handlers.has(message.method)
    ) {
      return;
    }
    event.preventDefault();

    const mcp = this.options.mcp;
    const id = crypto.randomUUID();

    socket.once("close", () => {
      for (const hook of this.hooks.mcpClosed) {
        hook(id);
      }
    });

    serveStdio(
      () => {
        const server = new McpServer(mcp.serverInfo, {
          capabilities: { tools: { listChanged: false } },
          instructions: mcp.instructions,
        });

        for (const [method, { name, ...config }] of this.tools) {
          server.registerTool(
            name,
            { ...config, inputSchema: config.inputSchema.strict() },
            (args: unknown, ctx: ServerContext) => {
              const event = { method, args, ctx, server, mcpClientId: id };
              return this.handleMcpTool(event);
            },
          );
        }

        return server;
      },
      {
        transport: new SocketServerTransport(
          socket,
          received,
          mcp.sizeLimit ?? 16 * 1024 * 1024,
        ),
        onerror: (error) =>
          this.log.warn("MCP connection error", error.message),
      },
    );
  }

  on<K extends keyof RpcServerHooks>(name: K, hook: RpcServerHooks[K]): void {
    this.hooks[name].push(hook);
  }

  /** Handles requests for `name`. Call `dispose` on the result to stop. */
  addMethod<K extends keyof MethodMap>(
    name: K,
    handler: MethodMap[K],
    options: AddMethodOptions<Parameters<MethodMap[K]>[0]> = {},
  ): Disposable {
    const method = expandMethod(String(name), options.values);
    this.handlers.set(method, handler);
    // A param the method doesn't know is a mistake, not something to drop silently.
    this.paramsSchemas.set(method, options.paramsSchema?.strict());
    if (options.mcpTool) {
      this.tools.set(method, options.mcpTool);
    }
    this.server.addMethodAdvanced(method, this.respond);
    return {
      dispose: () => {
        if (this.handlers.get(method) === handler) {
          this.handlers.delete(method);
          this.paramsSchemas.delete(method);
          this.tools.delete(method);
          this.server.removeMethod(method);
        }
      },
    };
  }

  unregisterAll(): void {
    for (const name of this.handlers.keys()) {
      this.server.removeMethod(name);
    }
    this.handlers.clear();
    this.paramsSchemas.clear();
    this.tools.clear();
  }

  cancel(id: JSONRPCID): void {
    const error = new JSONRPCErrorException(
      "The request was cancelled.",
      RpcErrorCode.RequestCancelled,
    );
    this.runningRequests.get(id)?.abort(error);
  }

  cancelAll(message?: string): void {
    for (const controller of this.runningRequests.values()) {
      const error = new JSONRPCErrorException(
        message ?? "The request was cancelled.",
        RpcErrorCode.RequestCancelled,
      );
      controller.abort(error);
    }
  }

  private async handleMcpTool(event: {
    method: string;
    args: unknown;
    ctx: ServerContext;
    server: McpServer;
    mcpClientId: string;
  }): Promise<CallToolResult> {
    const client =
      event.ctx.mcpReq.envelope?.[CLIENT_INFO_META_KEY] ??
      // For clients older than 2026-07-28
      event.server.server.getClientVersion();
    try {
      const response = await this.handleRequest(
        {
          jsonrpc: JSONRPC,
          id: `mcp_${crypto.randomUUID()}`,
          method: event.method,
          params: event.args,
        },
        {
          signal: event.ctx.mcpReq.signal,
          context: {
            mcp: {
              id: event.mcpClientId,
              name:
                client?.title?.trim() || client?.name?.trim() || "MCP client",
            },
          },
        },
      );
      if (isErrorResponse(response)) {
        const { message, code, data } = response.error;
        throw new JSONRPCErrorException(message, code, data);
      }
      // Methods that only do something have nothing to return.
      const output = response.result ?? "Done.";
      const text =
        typeof output === "string"
          ? output
          : JSON.stringify(output, serializeBigInt);
      return { content: [{ type: "text", text }] };
    } catch (error) {
      return {
        isError: true,
        content: [{ type: "text", text: describeError(error) }],
      };
    }
  }

  private handleMessage(event: {
    data: any;
    reply?: Reply;
    signal?: AbortSignal;
  }): void {
    const data = event.data;
    const isBatch = Array.isArray(data) && data.every(isMessage);
    // A shared port also carries responses and other traffic: answering them would loop
    if (!event.reply && !isMessage(data) && !isBatch) {
      return;
    }
    const reply = event.reply ?? this.postResponse;
    this.receive(data, event.signal, reply).catch((e) =>
      reply(errorResponse(null, e)),
    );
  }

  private async receive(
    message: unknown,
    signal: AbortSignal | undefined,
    reply: Reply,
  ): Promise<void> {
    const response = await this.server.receive(message as any, { signal });
    // The library unwraps a batch left with one response; JSON-RPC wants an array
    if (
      Array.isArray(message) &&
      message.length > 0 &&
      response !== null &&
      !Array.isArray(response)
    ) {
      reply([response]);
      return;
    }
    reply(response);
  }

  private postResponse(
    response: JSONRPCResponse | JSONRPCResponse[] | null,
  ): void {
    if (response !== null) {
      this.port.postMessage(response);
    }
  }

  private async respond(
    request: JSONRPCRequest,
    serverParams: ServerParams,
  ): Promise<JSONRPCSuccessResponse | null> {
    const options = serverParams as RespondOptions;
    try {
      if (request.id !== undefined && this.runningRequests.has(request.id)) {
        throw new JSONRPCErrorException(
          `A request with id ${JSON.stringify(request.id)} is already running.`,
          JSONRPCErrorCode.InvalidRequest,
        );
      }
      this.runningRequests.set(request.id, options.controller);
      for (const hook of this.hooks.beforeValidation) {
        await hook(request.params, options.context);
      }

      options.controller.signal.throwIfAborted();

      const cancelled = Promise.withResolvers<never>();
      options.controller.signal.addEventListener(
        "abort",
        () => cancelled.reject(options.controller.signal.reason),
        { once: true },
      );

      const handler = this.handlers.get(request.method);
      if (!handler) {
        throw new JSONRPCErrorException(
          `Unknown method "${request.method}".`,
          JSONRPCErrorCode.MethodNotFound,
        );
      }

      // The MCP server already checked an agent's call against the tool's inputSchema.
      const paramsSchema = options.context.mcp
        ? undefined
        : this.paramsSchemas.get(request.method);
      const parsed = paramsSchema?.safeParse(request.params);
      if (parsed && !parsed.success) {
        const issue = parsed.error.issues[0];
        const params = "params" in issue ? issue.params : undefined;
        throw new JSONRPCErrorException(
          issue.message,
          JSONRPCErrorCode.InvalidParams,
          { code: params?.code, hint: params?.hint, mcpHint: params?.mcpHint },
        );
      }

      const result = await Promise.race([
        handler(parsed ? parsed.data : request.params, options.context),
        cancelled.promise,
      ]);

      if (request.id === undefined) {
        return null;
      }

      return {
        jsonrpc: JSONRPC,
        id: request.id,
        result: result === undefined ? null : result,
      };
    } finally {
      if (this.runningRequests.get(request.id) === options.controller) {
        this.runningRequests.delete(request.id);
      }
    }
  }

  async handleRequest(
    request: JSONRPCRequest,
    options: ServerParams = {},
  ): Promise<JSONRPCResponse | null> {
    return await this.server.receive(request, options);
  }

  private async receiveRequest(
    next: JSONRPCServerMiddlewareNext<ServerParams>,
    request: JSONRPCRequest,
    serverParams: ServerParams,
  ): Promise<JSONRPCResponse | null> {
    if (request.method === "$/cancelRequest") {
      this.cancel(request.params?.id);
      return null;
    }

    const controller = new AbortController();
    const context: RequestContext = {
      ...serverParams.context,
      request,
      startedAt: Date.now(),
      signal: controller.signal,
      log: this.log,
    };
    const signal = serverParams.signal;
    const cancelled = new JSONRPCErrorException(
      "The request was cancelled.",
      RpcErrorCode.RequestCancelled,
    );
    const onCallerAbort = () => controller.abort(cancelled);

    if (signal?.aborted) {
      onCallerAbort();
    } else {
      signal?.addEventListener("abort", onCallerAbort, { once: true });
    }

    try {
      let response: JSONRPCResponse | null;
      try {
        for (const hook of this.hooks.onRequest) {
          await hook(context);
        }
        const options: RespondOptions = { signal, context, controller };
        response = await next(request, options);
      } catch (e) {
        response =
          request.id === undefined ? null : errorResponse(request.id, e);
      }

      for (const hook of this.hooks.afterRequest) {
        await hook(context, response);
      }
      return response;
    } finally {
      signal?.removeEventListener("abort", onCallerAbort);
    }
  }
}
