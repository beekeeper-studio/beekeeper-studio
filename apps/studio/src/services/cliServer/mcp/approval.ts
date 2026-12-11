import { CancelError, type OpenConnection } from "@beekeeperstudio/rpc";
import { mcpError } from "./errors";

/**
 * Waits for the user to answer, but not for longer than `waitMs`: many MCP
 * clients give up on a call after 60 seconds. The prompt stays open either way.
 */
export function waitForApproval(
  approval: Promise<unknown>,
  connection: OpenConnection,
  signal: AbortSignal,
  waitMs = 30_000,
): Promise<unknown> {
  const stopped = Promise.withResolvers<never>();
  const timer = setTimeout(
    () =>
      stopped.reject(
        mcpError(
          "APPROVAL_PENDING",
          `Waiting for the user to approve access to "${connection.name}" in Beekeeper Studio.`,
          "Ask the user to answer the request in Beekeeper Studio, then call the tool again. " +
            "The request stays open until it is answered.",
        ),
      ),
    waitMs,
  );
  const cancel = () =>
    stopped.reject(new CancelError("", "The request was cancelled."));
  if (signal.aborted) {
    cancel();
  }
  signal.addEventListener("abort", cancel, { once: true });
  return Promise.race([approval, stopped.promise]).finally(() => {
    clearTimeout(timer);
    signal.removeEventListener("abort", cancel);
  });
}
