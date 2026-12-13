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
 * the app serves MCP.
 *
 * Resolves once the connection closes.
 *
 * @throws the connect error when the socket can't be reached
 */
export async function pipeMcp(
  options: McpPipeOptions,
): Promise<{ endedBy: "client" | "server" }> {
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
  return { endedBy: hungUp || stdin.readableEnded ? "client" : "server" };
}
