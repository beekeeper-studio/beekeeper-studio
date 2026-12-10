import net from "net";
import type { Readable, Writable } from "stream";

export interface McpPipeOptions {
  socketPath: string;
  /** Defaults to process.stdin. */
  stdin?: Readable;
  /** Defaults to process.stdout. */
  stdout?: Writable;
  /** Closes the connection, as closing stdin does. */
  signal?: AbortSignal;
  /** Called when the socket can't be reached, before the promise rejects, as in ClientOptions. */
  onConnectError?: (error: unknown) => void;
}

/** Which side ended the session: the MCP client, or the app. */
export type McpPipeEnd = "client" | "app";

function connect(socketPath: string): Promise<net.Socket> {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection(socketPath);
    socket.once("error", reject);
    socket.once("connect", () => {
      socket.off("error", reject);
      resolve(socket);
    });
  });
}

/**
 * `bks mcp`: copies bytes between stdin and stdout and the app's socket, where
 * the app serves MCP. Nothing here reads the messages.
 *
 * Resolves once the connection closes, with the side that closed it. An MCP
 * client stops a server by closing stdin: the socket is then ended, and the
 * app's last replies still reach stdout before it closes.
 *
 * @throws the connect error when the socket can't be reached
 */
export async function pipeMcp(options: McpPipeOptions): Promise<McpPipeEnd> {
  const stdin = options.stdin ?? process.stdin;
  const stdout = options.stdout ?? process.stdout;
  const socket = await connect(options.socketPath).catch((error) => {
    options.onConnectError?.(error);
    throw error;
  });

  let hungUp = false;
  const hangUp = () => {
    hungUp = true;
    socket.destroy();
  };
  // stdout fails (EPIPE) once the client is gone.
  stdout.once("error", hangUp);
  options.signal?.addEventListener("abort", hangUp, { once: true });
  // "close" follows every socket error.
  socket.on("error", () => { });

  stdin.pipe(socket);
  socket.pipe(stdout, { end: false });
  if (options.signal?.aborted) hangUp();
  await new Promise((resolve) => socket.once("close", resolve));

  stdin.unpipe(socket);
  // Stop reading, so an open stdin doesn't keep the process alive.
  stdin.pause();
  stdout.off("error", hangUp);
  options.signal?.removeEventListener("abort", hangUp);
  return hungUp || stdin.readableEnded ? "client" : "app";
}
